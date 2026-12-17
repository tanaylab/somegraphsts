#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "internal.h"
#include "simd.h"
#include "somegraphs.h"

// The costs and the sizes of the placement, as `LABEL_OUTSIDE_PIXEL_COST`, `LABEL_LINE_CROSSING_COST`,
// `LABEL_MARKERS_GRID_SIZE`, `LABEL_JOINT_PLACES_COUNT` and `LABEL_PLACEMENT_MAX_ROUNDS` of label_placement.ts.
#define OUTSIDE_PIXEL_COST 2.0
#define LINE_CROSSING_COST 100.0
#define MARKERS_GRID_SIZE 32.0
#define JOINT_PLACES_COUNT 30U
#define MAX_ROUNDS 20U

// The distance (in pixels, along each axis) within which a marker's center is at a label's point, so it is the label's
// own marker. They may be computed apart.
#define OWN_MARKER_DISTANCE 1e-3

// JavaScript's `Math.PI`.
#define PI 3.141592653589793

// The most cells of the grid of the labels which a label's envelope spans along each axis (see `struct label_grid`).
#define MAX_GRID_SPAN 3U

// The index of a place which is after every place, so no place loses a tie to it.
#define AFTER_ALL_PLACES INT32_MAX

// The units of work (see `count_work`) of each pair of a place with another label's place or with a marker, and of
// each step of collecting neighbours. One takes about the time of 25 distance terms.
#define PAIR_WORK_UNITS 25U

// A box, as its left, top, right and bottom, in pixels from the top left of the plot area.
struct box {
    double left;
    double top;
    double right;
    double bottom;
};

// A segment, from its start to its end.
struct segment {
    double start_x;
    double start_y;
    double end_x;
    double end_y;
};

// A candidate place of a label. Its envelope is the bounding box of its box and its line. Two places whose envelopes
// don't overlap cost each other exactly 0, so the placement skips such costs, since adding them changes no sum.
struct place {
    struct box envelope;
    struct box box;
    struct segment line;
    double cost; // Its own cost: its turn and its length, the markers it is over, and its pixels outside the plot area.
};

// A marker, as a circle.
struct marker {
    double x;
    double y;
    double radius;
};

// The markers whose centers are in one cell of the grid of the markers: those from `start` up to `end` in the sorted
// markers.
struct marker_run {
    int64_t cell_x;
    int64_t cell_y;
    unsigned start;
    unsigned end;
};

// The state of a label while the labels are placed.
struct label {
    struct box envelope;       // The envelope of all its places.
    struct box tried_envelope; // The envelope of the places it tries in a joint move.
    int64_t first_cell_x;      // The first column of the grid of the labels which its envelope spans.
    int64_t first_cell_y;      // The first row of the grid of the labels which its envelope spans.
    unsigned n_cells_x;        // The number of columns its envelope spans.
    unsigned n_cells_y;        // The number of rows its envelope spans.
    int place;                 // The index of its place, or -1 if it isn't placed yet.
    unsigned n_clear_places;   // The number of its places which cost only their turn and their length.
    int changed_at;            // The number of moves when its place or the cost of a place it tries last changed.
    int joint_tried_at;        // The number of moves before its joint moves with the later labels were last tried.
    bool is_scan_stale;        // Whether something it depends on changed since it was last moved alone.
};

// The grid of the labels, which finds the labels whose envelopes overlap a label's (its neighbours). A cell is a pixel
// larger than the largest side of an envelope, so an envelope spans at most `MAX_GRID_SPAN` cells along each axis (2,
// but for the rounding of far coordinates). Each entry is a label in a cell which its envelope spans, sorted by the
// cell's column, then by its row, then by the label.
struct label_grid {
    double cell_size;
    unsigned n_entries;
    int64_t *cell_x_per_entry;
    int64_t *cell_y_per_entry;
    unsigned *label_per_entry;
};

// The state of a placement of labels (see `somegraphs_place_point_labels`).
//
// A label's costs are computed again only after something they depend on changes. Whether it moves alone
// (`is_scan_stale`) changes when it moves, or when another label moves from or to a place which may cost something to
// any of its places. A label tries some places in a joint move: its current place, then its joint places (its cheapest
// places by their own costs). Their envelope is its `tried_envelope`. The cost of each is kept in `tried_costs`, at
// `label_index * n_tried_places` plus its index among them. It changes when another label moves from or to a place
// which may cost it something, and that of the current place also when the label moves (`are_tried_costs_stale`). The
// moves are counted in `n_moves`.
struct labels_placement {
    // The inputs (see `somegraphs_place_point_labels`).
    unsigned n_labels;
    const double *x_per_label;
    const double *y_per_label;
    const double *standoff_per_label;
    const unsigned *shape_per_label;
    unsigned n_places;
    const int32_t *ax_per_place;
    const int32_t *ay_per_place;
    const double *cost_per_place;
    const double *half_width_per_shape;
    const double *half_height_per_shape;
    unsigned n_markers;
    double plot_width;
    double plot_height;

    unsigned n_joint_places;     // The number of each label's cheapest places which a joint move tries.
    unsigned n_tried_places;     // The number of places each label tries in a joint move.
    struct place *places;        // The places of each label, at `label_index * n_places + place_index`.
    struct label *labels;        // The state of each label.
    unsigned *place_order;       // The places of each label by their own costs (ties by index), the joint places first.
    double *tried_costs;         // The cost of each place each label tries in a joint move.
    bool *are_tried_costs_stale; // Whether each of these costs must be computed again.
    unsigned *near_labels;       // The labels which may cost something to the label being moved.
    unsigned *pair_neighbours;   // The neighbours of the first label of the joint moves.
    unsigned *label_order;       // The labels by their numbers of clear places (ties by index).
    unsigned *sort_buffer;       // The buffer of every sort.
    int n_moves;                 // The number of moves so far.
    struct label_grid grid;      // The grid of the labels.

    struct marker *markers;         // The markers, sorted by their cells (by column, then row), then by their index.
    struct marker_run *marker_runs; // The runs of the sorted markers in each cell, in the same order.
    unsigned n_marker_runs;         // The number of runs.
    double largest_radius;          // The largest radius of a marker (0 without markers).
    int64_t *cell_x_per_marker;     // The column of the cell of each marker, while sorting them.
    int64_t *cell_y_per_marker;     // The row of the cell of each marker, while sorting them.
    unsigned *marker_order;         // The order of the sorted markers.
    unsigned *gathered_runs;        // The runs of the markers within the reach of a label's places.
    int64_t *cells_per_place;       // The cells which each place of a label searches (see `set_place_cells`).
    int64_t *entry_cells;           // The cells of the unsorted entries of the grid of the labels, 2 per entry.
    unsigned *entry_labels;         // The labels of the unsorted entries of the grid of the labels.
    unsigned *entry_order;          // The order of the sorted entries of the grid of the labels.
};

// The cheapest place of a label (-1 if there is none), its cost, and the cost of the first place it tries.
struct place_choice {
    int place;
    double cost;
    double first_cost;
};

// The smaller of 2 values, as JavaScript's `Math.min` gives it (for values which aren't NaN).
static inline double min_of(double first, double second) {
    return first < second ? first : second;
}

// The larger of 2 values, as JavaScript's `Math.max` gives it (for values which aren't NaN).
static inline double max_of(double first, double second) {
    return first > second ? first : second;
}

// The largest of 2 sizes.
static inline uint64_t largest_size(uint64_t first, uint64_t second) {
    return first > second ? first : second;
}

// Whether two boxes overlap (touching doesn't count).
static inline bool do_boxes_overlap(const struct box *first, const struct box *second) {
    if (first->left >= second->right || second->left >= first->right || first->top >= second->bottom) {
        return false;
    }
    return second->top < first->bottom;
}

// The area (in square pixels) where two boxes overlap, 0 if they don't (touching doesn't count).
static inline double overlap_area(const struct box *first, const struct box *second) {
    double overlap_width = min_of(first->right, second->right) - max_of(first->left, second->left);
    double overlap_height = min_of(first->bottom, second->bottom) - max_of(first->top, second->top);
    return overlap_width > 0 && overlap_height > 0 ? overlap_width * overlap_height : 0.0;
}

bool is_segment_over_circle(double start_x, double start_y, double end_x, double end_y, double center_x,
                            double center_y, double radius) {
    double delta_x = end_x - start_x;
    double delta_y = end_y - start_y;
    double squared_length = (delta_x * delta_x) + (delta_y * delta_y);
    double fraction = 0.0;
    if (squared_length != 0) {
        fraction = min_of(
            max_of((((center_x - start_x) * delta_x) + ((center_y - start_y) * delta_y)) / squared_length, 0), 1);
    }
    double nearest_x = start_x + (fraction * delta_x);
    double nearest_y = start_y + (fraction * delta_y);
    return ((nearest_x - center_x) * (nearest_x - center_x)) + ((nearest_y - center_y) * (nearest_y - center_y)) <
           radius * radius;
}

// The sign of the turn from the segment from (`start_x`, `start_y`) to (`end_x`, `end_y`) towards a point.
static inline double turn_sign(double start_x, double start_y, double end_x, double end_y, double point_x,
                               double point_y) {
    double turn = ((end_x - start_x) * (point_y - start_y)) - ((end_y - start_y) * (point_x - start_x));
    if (turn > 0) {
        return 1.0;
    }
    return turn < 0 ? -1.0 : 0.0;
}

bool do_segments_cross(double first_start_x, double first_start_y, double first_end_x, double first_end_y,
                       double second_start_x, double second_start_y, double second_end_x, double second_end_y) {
    if (max_of(first_start_x, first_end_x) <= min_of(second_start_x, second_end_x) ||
        max_of(second_start_x, second_end_x) <= min_of(first_start_x, first_end_x) ||
        max_of(first_start_y, first_end_y) <= min_of(second_start_y, second_end_y) ||
        max_of(second_start_y, second_end_y) <= min_of(first_start_y, first_end_y)) {
        return false;
    }
    if (turn_sign(first_start_x, first_start_y, first_end_x, first_end_y, second_start_x, second_start_y) *
            turn_sign(first_start_x, first_start_y, first_end_x, first_end_y, second_end_x, second_end_y) >=
        0) {
        return false;
    }
    return turn_sign(second_start_x, second_start_y, second_end_x, second_end_y, first_start_x, first_start_y) *
               turn_sign(second_start_x, second_start_y, second_end_x, second_end_y, first_end_x, first_end_y) <
           0;
}

// Whether a line passes through a box (touching doesn't count). It is clipped to the box (Liang-Barsky), by its left,
// right, top and bottom edges. The part inside the box is from `low_fraction` to `high_fraction`.
static bool does_line_cross_box(const struct segment *line, const struct box *box) {
    double delta_x = line->end_x - line->start_x;
    double delta_y = line->end_y - line->start_y;
    const double deltas[4] = {-delta_x, delta_x, -delta_y, delta_y};
    const double distances[4] = {
        line->start_x - box->left,
        box->right - line->start_x,
        line->start_y - box->top,
        box->bottom - line->start_y,
    };
    double low_fraction = 0.0;
    double high_fraction = 1.0;
    for (unsigned edge = 0; edge < 4; edge += 1) {
        double delta = deltas[edge];
        double distance = distances[edge];
        if (delta == 0) {
            if (distance <= 0) {
                return false;
            }
        } else if (delta < 0) {
            low_fraction = max_of(low_fraction, distance / delta);
        } else {
            high_fraction = min_of(high_fraction, distance / delta);
        }
    }
    return low_fraction < high_fraction;
}

// The cost of two labels in their places: the pixels where their boxes overlap, their lines crossing, and each line
// crossing the other's box.
static double labels_pair_cost(const struct place *first, const struct place *second) {
    double cost = overlap_area(&first->box, &second->box);
    if (do_segments_cross(first->line.start_x, first->line.start_y, first->line.end_x, first->line.end_y,
                          second->line.start_x, second->line.start_y, second->line.end_x, second->line.end_y)) {
        cost += LINE_CROSSING_COST;
    }
    if (does_line_cross_box(&first->line, &second->box)) {
        cost += LINE_CROSSING_COST;
    }
    if (does_line_cross_box(&second->line, &first->box)) {
        cost += LINE_CROSSING_COST;
    }
    return cost;
}

// Whether two places of labels may cost each other something (see `struct place`).
static inline bool may_places_cost(const struct place *first, const struct place *second) {
    return do_boxes_overlap(&first->envelope, &second->envelope);
}

// Whether two places of labels cost each other something.
static bool does_pair_cost(const struct place *first, const struct place *second) {
    if (!may_places_cost(first, second)) {
        return false;
    }
    return labels_pair_cost(first, second) > 0;
}

// A place of a label.
static inline struct place *label_place(const struct labels_placement *placement, unsigned label_index,
                                        unsigned place_index) {
    return &placement->places[((size_t)label_index * placement->n_places) + place_index];
}

// The current place of a placed label.
static inline struct place *current_place(const struct labels_placement *placement, unsigned label_index) {
    return label_place(placement, label_index, (unsigned)placement->labels[label_index].place);
}

// A joint place of a label (see `struct labels_placement`).
static inline unsigned joint_place(const struct labels_placement *placement, unsigned label_index,
                                   unsigned joint_index) {
    return placement->place_order[((size_t)label_index * placement->n_places) + joint_index];
}

// A place which a label tries in a joint move: its current place (at tried index 0), then its joint places.
static inline unsigned tried_place(const struct labels_placement *placement, unsigned label_index,
                                   unsigned tried_index) {
    return tried_index == 0 ? (unsigned)placement->labels[label_index].place
                            : joint_place(placement, label_index, tried_index - 1);
}

// Lay out the workspace of a placement (see `struct arena`).
static void lay_out(struct labels_placement *placement, struct arena *arena) {
    unsigned n_labels = placement->n_labels;
    unsigned n_markers = placement->n_markers;
    placement->n_joint_places = placement->n_places < JOINT_PLACES_COUNT ? placement->n_places : JOINT_PLACES_COUNT;
    placement->n_tried_places = placement->n_joint_places + 1;
    uint64_t n_positions = (uint64_t)n_labels * placement->n_places;
    uint64_t n_tried = (uint64_t)n_labels * placement->n_tried_places;
    uint64_t n_entries = (uint64_t)n_labels * MAX_GRID_SPAN * MAX_GRID_SPAN;
    placement->places = take(arena, n_positions, sizeof(struct place));
    placement->labels = take(arena, n_labels, sizeof(struct label));
    placement->place_order = take(arena, n_positions, sizeof(unsigned));
    placement->tried_costs = take(arena, n_tried, sizeof(double));
    placement->are_tried_costs_stale = take(arena, n_tried, sizeof(bool));
    placement->near_labels = take(arena, n_labels, sizeof(unsigned));
    placement->pair_neighbours = take(arena, n_labels, sizeof(unsigned));
    placement->label_order = take(arena, n_labels, sizeof(unsigned));
    placement->sort_buffer =
        take(arena, largest_size(largest_size(placement->n_places, n_labels), largest_size(n_markers, n_entries)),
             sizeof(unsigned));
    placement->grid.cell_x_per_entry = take(arena, n_entries, sizeof(int64_t));
    placement->grid.cell_y_per_entry = take(arena, n_entries, sizeof(int64_t));
    placement->grid.label_per_entry = take(arena, n_entries, sizeof(unsigned));
    placement->entry_cells = take(arena, 2 * n_entries, sizeof(int64_t));
    placement->entry_labels = take(arena, n_entries, sizeof(unsigned));
    placement->entry_order = take(arena, n_entries, sizeof(unsigned));
    placement->markers = take(arena, n_markers, sizeof(struct marker));
    placement->marker_runs = take(arena, n_markers, sizeof(struct marker_run));
    placement->cell_x_per_marker = take(arena, n_markers, sizeof(int64_t));
    placement->cell_y_per_marker = take(arena, n_markers, sizeof(int64_t));
    placement->marker_order = take(arena, n_markers, sizeof(unsigned));
    placement->gathered_runs = take(arena, n_markers, sizeof(unsigned));
    placement->cells_per_place = take(arena, 4 * (uint64_t)placement->n_places, sizeof(int64_t));
}

// The distance from the center of a box to its edge, in a direction (a unit vector).
static double box_edge_distance(double direction_x, double direction_y, double half_width, double half_height) {
    if (direction_x == 0) {
        return half_height;
    }
    if (direction_y == 0) {
        return half_width;
    }
    return min_of(half_width / __builtin_fabs(direction_x), half_height / __builtin_fabs(direction_y));
}

// Set the box, the line and the envelope of a place of a label, whose box's center is offset from its point by `ax`
// and `ay`. Plotly draws the line from the point towards the box's center, up to the box's edge.
static void set_place_geometry(struct place *place, double point_x, double point_y, double standoff, int32_t ax,
                               int32_t ay, double half_width, double half_height) {
    double center_x = point_x + ax;
    double center_y = point_y + ay;
    double offset_length = __builtin_sqrt(((double)ax * ax) + ((double)ay * ay));
    double line_direction_x = ax / offset_length;
    double line_direction_y = ay / offset_length;
    double edge_distance = box_edge_distance(line_direction_x, line_direction_y, half_width, half_height);
    struct box *box = &place->box;
    struct segment *line = &place->line;
    *box = (struct box){center_x - half_width, center_y - half_height, center_x + half_width, center_y + half_height};
    *line = (struct segment){
        point_x + (standoff * line_direction_x),
        point_y + (standoff * line_direction_y),
        center_x - (edge_distance * line_direction_x),
        center_y - (edge_distance * line_direction_y),
    };
    place->envelope = (struct box){
        min_of(min_of(box->left, line->start_x), line->end_x),
        min_of(min_of(box->top, line->start_y), line->end_y),
        max_of(max_of(box->right, line->start_x), line->end_x),
        max_of(max_of(box->bottom, line->start_y), line->end_y),
    };
}

// Grow an envelope to hold another.
static inline void grow_envelope(struct box *envelope, const struct box *other) {
    if (other->left < envelope->left) {
        envelope->left = other->left;
    }
    if (other->top < envelope->top) {
        envelope->top = other->top;
    }
    if (other->right > envelope->right) {
        envelope->right = other->right;
    }
    if (other->bottom > envelope->bottom) {
        envelope->bottom = other->bottom;
    }
}

// An envelope which holds nothing, which grows to hold others.
static inline struct box empty_envelope(void) {
    return (struct box){__builtin_inf(), __builtin_inf(), -__builtin_inf(), -__builtin_inf()};
}

// Set the places of each label (but their costs), from its shape's table, and the envelope of all its places.
static void set_places(struct labels_placement *placement, unsigned n_shapes) {
    unsigned n_places = placement->n_places;
    for (unsigned label_index = 0; label_index < placement->n_labels; label_index += 1) {
        unsigned shape = placement->shape_per_label[label_index];
        if (shape >= n_shapes) {
            __builtin_trap(); // UNTESTED
        }
        struct label *label = &placement->labels[label_index];
        label->envelope = empty_envelope();
        size_t first_position = (size_t)shape * n_places;
        for (unsigned place_index = 0; place_index < n_places; place_index += 1) {
            struct place *place = label_place(placement, label_index, place_index);
            set_place_geometry(place, placement->x_per_label[label_index], placement->y_per_label[label_index],
                               placement->standoff_per_label[label_index],
                               placement->ax_per_place[first_position + place_index],
                               placement->ay_per_place[first_position + place_index],
                               placement->half_width_per_shape[shape], placement->half_height_per_shape[shape]);
            place->cost = placement->cost_per_place[first_position + place_index];
            grow_envelope(&label->envelope, &place->envelope);
        }
    }
}

// The cell of the grid of the markers of a coordinate.
static inline int64_t marker_cell(double coordinate) {
    return (int64_t)__builtin_floor(coordinate / MARKERS_GRID_SIZE);
}

// Whether a marker goes before another: by the column of its cell, by the row, then by its index.
static bool is_marker_before(const void *context, unsigned marker_index, unsigned other_marker_index) {
    const struct labels_placement *placement = context;
    int64_t cell_x = placement->cell_x_per_marker[marker_index];
    int64_t other_cell_x = placement->cell_x_per_marker[other_marker_index];
    if (cell_x != other_cell_x) {
        return cell_x < other_cell_x;
    }
    return placement->cell_y_per_marker[marker_index] < placement->cell_y_per_marker[other_marker_index];
}

// Sort the markers by their cells, and find the runs of each cell.
static void sort_markers(struct labels_placement *placement, const double *x_per_marker, const double *y_per_marker,
                         const double *radius_per_marker) {
    unsigned n_markers = placement->n_markers;
    placement->largest_radius = 0.0;
    for (unsigned marker_index = 0; marker_index < n_markers; marker_index += 1) {
        placement->cell_x_per_marker[marker_index] = marker_cell(x_per_marker[marker_index]);
        placement->cell_y_per_marker[marker_index] = marker_cell(y_per_marker[marker_index]);
        placement->marker_order[marker_index] = marker_index;
        placement->largest_radius = max_of(placement->largest_radius, radius_per_marker[marker_index]);
    }
    merge_sort(placement->marker_order, n_markers, placement->sort_buffer, is_marker_before, placement);
    placement->n_marker_runs = 0;
    for (unsigned sorted_index = 0; sorted_index < n_markers; sorted_index += 1) {
        unsigned marker_index = placement->marker_order[sorted_index];
        placement->markers[sorted_index] = (struct marker){
            x_per_marker[marker_index],
            y_per_marker[marker_index],
            radius_per_marker[marker_index],
        };
        int64_t cell_x = placement->cell_x_per_marker[marker_index];
        int64_t cell_y = placement->cell_y_per_marker[marker_index];
        struct marker_run *run = &placement->marker_runs[placement->n_marker_runs];
        if (placement->n_marker_runs > 0 && run[-1].cell_x == cell_x && run[-1].cell_y == cell_y) {
            run[-1].end = sorted_index + 1;
        } else {
            *run = (struct marker_run){cell_x, cell_y, sorted_index, sorted_index + 1};
            placement->n_marker_runs += 1;
        }
    }
}

// The index of the first run of the markers whose cell isn't before a cell (by column, then by row).
static unsigned first_run_from(const struct labels_placement *placement, int64_t cell_x, int64_t cell_y) {
    unsigned low = 0;
    unsigned high = placement->n_marker_runs;
    while (low < high) {
        unsigned middle = low + ((high - low) / 2);
        const struct marker_run *run = &placement->marker_runs[middle];
        if (run->cell_x < cell_x || (run->cell_x == cell_x && run->cell_y < cell_y)) {
            low = middle + 1;
        } else {
            high = middle;
        }
    }
    return low;
}

// Gather the runs of the markers in the cells of a range (by column, then by row). Return how many there are.
static unsigned gather_runs(const struct labels_placement *placement, const int64_t *cells, unsigned *gathered) {
    int64_t first_cell_x = cells[0];
    int64_t last_cell_x = cells[1];
    int64_t first_cell_y = cells[2];
    int64_t last_cell_y = cells[3];
    unsigned n_gathered = 0;
    unsigned run_index = first_run_from(placement, first_cell_x, first_cell_y);
    while (run_index < placement->n_marker_runs && placement->marker_runs[run_index].cell_x <= last_cell_x) {
        const struct marker_run *run = &placement->marker_runs[run_index];
        if (run->cell_y < first_cell_y) {
            run_index = first_run_from(placement, run->cell_x, first_cell_y);
        } else if (run->cell_y > last_cell_y) {
            run_index = first_run_from(placement, run->cell_x + 1, first_cell_y);
        } else {
            gathered[n_gathered] = run_index;
            n_gathered += 1;
            run_index += 1;
        }
    }
    return n_gathered;
}

// Set the cells of the grid of the markers which a place searches: its first and last columns, then its first and
// last rows. The line ends at the box, so one search covers both.
static void set_place_cells(const struct labels_placement *placement, const struct place *place, int64_t *cells) {
    double largest_radius = placement->largest_radius;
    cells[0] = marker_cell(min_of(place->box.left, place->line.start_x) - largest_radius);
    cells[1] = marker_cell(max_of(place->box.right, place->line.start_x) + largest_radius);
    cells[2] = marker_cell(min_of(place->box.top, place->line.start_y) - largest_radius);
    cells[3] = marker_cell(max_of(place->box.bottom, place->line.start_y) + largest_radius);
}

// The cost of the markers in a run to a place of a label at a point: the pixels of its box over each, and its line
// over each. A marker at the point is the label's own, and doesn't count.
static double run_markers_cost(const struct labels_placement *placement, const struct marker_run *run,
                               const struct place *place, double point_x, double point_y, double cost) {
    count_work((uint64_t)(run->end - run->start) * PAIR_WORK_UNITS);
    for (unsigned marker_index = run->start; marker_index < run->end; marker_index += 1) {
        const struct marker *marker = &placement->markers[marker_index];
        if (__builtin_fabs(marker->x - point_x) < OWN_MARKER_DISTANCE &&
            __builtin_fabs(marker->y - point_y) < OWN_MARKER_DISTANCE) {
            continue;
        }
        double radius = marker->radius;
        const struct box square = {marker->x - radius, marker->y - radius, marker->x + radius, marker->y + radius};
        cost += (overlap_area(&place->box, &square) * PI) / 4;
        const struct segment *line = &place->line;
        if (is_segment_over_circle(line->start_x, line->start_y, line->end_x, line->end_y, marker->x, marker->y,
                                   radius)) {
            cost += LINE_CROSSING_COST;
        }
    }
    return cost;
}

// The costs of a place which don't depend on the other labels: its box outside the plot area, and the markers in the
// gathered runs within its cells.
static double place_static_cost(const struct labels_placement *placement, const struct place *place,
                                const int64_t *cells, const unsigned *gathered, unsigned n_gathered, double point_x,
                                double point_y) {
    const struct box *box = &place->box;
    const struct box plot = {0, 0, placement->plot_width, placement->plot_height};
    double box_area = (box->right - box->left) * (box->bottom - box->top);
    double cost = OUTSIDE_PIXEL_COST * (box_area - overlap_area(box, &plot));
    for (unsigned gathered_index = 0; gathered_index < n_gathered; gathered_index += 1) {
        const struct marker_run *run = &placement->marker_runs[gathered[gathered_index]];
        if (run->cell_x > cells[1]) {
            break;
        }
        if (run->cell_x >= cells[0] && run->cell_y >= cells[2] && run->cell_y <= cells[3]) {
            cost = run_markers_cost(placement, run, place, point_x, point_y, cost);
        }
    }
    return cost;
}

// Add to the cost of each place of a label the costs which don't depend on the other labels (see
// `place_static_cost`), and count its clear places. The runs within the reach of all its places are gathered once.
static void add_static_costs(struct labels_placement *placement, unsigned label_index) {
    unsigned n_places = placement->n_places;
    int64_t *cells_per_place = placement->cells_per_place;
    int64_t label_cells[4] = {INT64_MAX, INT64_MIN, INT64_MAX, INT64_MIN};
    for (unsigned place_index = 0; place_index < n_places; place_index += 1) {
        int64_t *cells = &cells_per_place[4 * (size_t)place_index];
        set_place_cells(placement, label_place(placement, label_index, place_index), cells);
        label_cells[0] = cells[0] < label_cells[0] ? cells[0] : label_cells[0];
        label_cells[1] = cells[1] > label_cells[1] ? cells[1] : label_cells[1];
        label_cells[2] = cells[2] < label_cells[2] ? cells[2] : label_cells[2];
        label_cells[3] = cells[3] > label_cells[3] ? cells[3] : label_cells[3];
    }
    unsigned n_gathered = gather_runs(placement, label_cells, placement->gathered_runs);
    struct label *label = &placement->labels[label_index];
    label->n_clear_places = 0;
    for (unsigned place_index = 0; place_index < n_places; place_index += 1) {
        struct place *place = label_place(placement, label_index, place_index);
        double cost =
            place_static_cost(placement, place, &cells_per_place[4 * (size_t)place_index], placement->gathered_runs,
                              n_gathered, placement->x_per_label[label_index], placement->y_per_label[label_index]);
        place->cost += cost;
        if (cost == 0) {
            label->n_clear_places += 1;
        }
    }
}

// Whether a place of a label goes before another by their own costs.
static bool is_cheaper_place(const void *context, unsigned place_index, unsigned other_place_index) {
    const struct place *places = context;
    return places[place_index].cost < places[other_place_index].cost;
}

// Sort the places of a label by their own costs. Ties keep the order of the places.
static void sort_places(struct labels_placement *placement, unsigned label_index) {
    unsigned *order = &placement->place_order[(size_t)label_index * placement->n_places];
    for (unsigned place_index = 0; place_index < placement->n_places; place_index += 1) {
        order[place_index] = place_index;
    }
    merge_sort(order, placement->n_places, placement->sort_buffer, is_cheaper_place,
               label_place(placement, label_index, 0));
}

// The cell of the grid of the labels of a coordinate.
static inline int64_t label_cell(const struct labels_placement *placement, double coordinate) {
    return (int64_t)__builtin_floor(coordinate / placement->grid.cell_size);
}

// Whether an entry of the grid of the labels goes before another: by the column of its cell, by the row, then by its
// label (which is the order of the entries before the sort).
static bool is_entry_before(const void *context, unsigned entry, unsigned other_entry) {
    const int64_t *entry_cells = context;
    if (entry_cells[2 * (size_t)entry] != entry_cells[2 * (size_t)other_entry]) {
        return entry_cells[2 * (size_t)entry] < entry_cells[2 * (size_t)other_entry];
    }
    return entry_cells[(2 * (size_t)entry) + 1] < entry_cells[(2 * (size_t)other_entry) + 1];
}

// Find the cells which the envelope of each label spans, and fill the grid of the labels with them.
static void fill_label_grid(struct labels_placement *placement) {
    struct label_grid *grid = &placement->grid;
    double largest_side = 0.0;
    for (unsigned label_index = 0; label_index < placement->n_labels; label_index += 1) {
        const struct box *envelope = &placement->labels[label_index].envelope;
        largest_side = max_of(largest_side, max_of(envelope->right - envelope->left, envelope->bottom - envelope->top));
    }
    grid->cell_size = largest_side + 1.0;
    unsigned n_entries = 0;
    for (unsigned label_index = 0; label_index < placement->n_labels; label_index += 1) {
        struct label *label = &placement->labels[label_index];
        label->first_cell_x = label_cell(placement, label->envelope.left);
        label->first_cell_y = label_cell(placement, label->envelope.top);
        int64_t n_cells_x = label_cell(placement, label->envelope.right) - label->first_cell_x + 1;
        int64_t n_cells_y = label_cell(placement, label->envelope.bottom) - label->first_cell_y + 1;
        if (n_cells_x > MAX_GRID_SPAN || n_cells_y > MAX_GRID_SPAN) {
            __builtin_trap(); // UNTESTED
        }
        label->n_cells_x = (unsigned)n_cells_x;
        label->n_cells_y = (unsigned)n_cells_y;
        for (unsigned column = 0; column < label->n_cells_x; column += 1) {
            for (unsigned row = 0; row < label->n_cells_y; row += 1) {
                placement->entry_cells[2 * (size_t)n_entries] = label->first_cell_x + column;
                placement->entry_cells[(2 * (size_t)n_entries) + 1] = label->first_cell_y + row;
                placement->entry_labels[n_entries] = label_index;
                placement->entry_order[n_entries] = n_entries;
                n_entries += 1;
            }
        }
    }
    merge_sort(placement->entry_order, n_entries, placement->sort_buffer, is_entry_before, placement->entry_cells);
    grid->n_entries = n_entries;
    for (unsigned sorted_index = 0; sorted_index < n_entries; sorted_index += 1) {
        unsigned entry = placement->entry_order[sorted_index];
        grid->cell_x_per_entry[sorted_index] = placement->entry_cells[2 * (size_t)entry];
        grid->cell_y_per_entry[sorted_index] = placement->entry_cells[(2 * (size_t)entry) + 1];
        grid->label_per_entry[sorted_index] = placement->entry_labels[entry];
    }
}

// The index of the first entry of the grid of the labels whose cell isn't before a cell (by column, then by row).
static unsigned first_entry_from(const struct label_grid *grid, int64_t cell_x, int64_t cell_y) {
    unsigned low = 0;
    unsigned high = grid->n_entries;
    while (low < high) {
        unsigned middle = low + ((high - low) / 2);
        int64_t middle_x = grid->cell_x_per_entry[middle];
        if (middle_x < cell_x || (middle_x == cell_x && grid->cell_y_per_entry[middle] < cell_y)) {
            low = middle + 1;
        } else {
            high = middle;
        }
    }
    return low;
}

// Collect the neighbours of a label, in ascending order: the other labels whose envelopes overlap its own. They are
// merged from the entries of the cells which its envelope spans, each holding its labels in ascending order. Return how
// many there are.
static unsigned collect_neighbours(const struct labels_placement *placement, unsigned label_index,
                                   unsigned *neighbours) {
    const struct label_grid *grid = &placement->grid;
    const struct label *label = &placement->labels[label_index];
    unsigned heads[MAX_GRID_SPAN * MAX_GRID_SPAN];
    unsigned ends[MAX_GRID_SPAN * MAX_GRID_SPAN];
    unsigned n_cells = 0;
    for (unsigned column = 0; column < label->n_cells_x; column += 1) {
        for (unsigned row = 0; row < label->n_cells_y; row += 1) {
            int64_t cell_x = label->first_cell_x + column;
            int64_t cell_y = label->first_cell_y + row;
            unsigned entry = first_entry_from(grid, cell_x, cell_y);
            heads[n_cells] = entry;
            while (entry < grid->n_entries && grid->cell_x_per_entry[entry] == cell_x &&
                   grid->cell_y_per_entry[entry] == cell_y) {
                entry += 1;
            }
            ends[n_cells] = entry;
            n_cells += 1;
        }
    }
    unsigned n_neighbours = 0;
    unsigned last_label_index = UINT32_MAX;
    uint64_t n_merged_entries = 0;
    for (;;) {
        unsigned least_cell = n_cells;
        for (unsigned cell = 0; cell < n_cells; cell += 1) {
            if (heads[cell] < ends[cell] && (least_cell == n_cells || grid->label_per_entry[heads[cell]] <
                                                                          grid->label_per_entry[heads[least_cell]])) {
                least_cell = cell;
            }
        }
        if (least_cell == n_cells) {
            count_work((n_merged_entries + 1) * n_cells * PAIR_WORK_UNITS);
            return n_neighbours;
        }
        unsigned other_label_index = grid->label_per_entry[heads[least_cell]];
        heads[least_cell] += 1;
        n_merged_entries += 1;
        if (other_label_index != last_label_index && other_label_index != label_index &&
            do_boxes_overlap(&placement->labels[other_label_index].envelope, &label->envelope)) {
            neighbours[n_neighbours] = other_label_index;
            n_neighbours += 1;
        }
        last_label_index = other_label_index;
    }
}

// Collect in the `near_labels` (in ascending order) the other placed labels which may cost something to a label in a
// place within an envelope: those whose places' envelopes overlap it. They are among its neighbours. Return how many
// there are.
static unsigned collect_near_labels(struct labels_placement *placement, unsigned label_index,
                                    const struct box *envelope) {
    unsigned *near_labels = placement->near_labels;
    unsigned n_neighbours = collect_neighbours(placement, label_index, near_labels);
    unsigned n_near_labels = 0;
    for (unsigned neighbour_index = 0; neighbour_index < n_neighbours; neighbour_index += 1) {
        unsigned other_label_index = near_labels[neighbour_index];
        if (placement->labels[other_label_index].place >= 0 &&
            do_boxes_overlap(&current_place(placement, other_label_index)->envelope, envelope)) {
            near_labels[n_near_labels] = other_label_index;
            n_near_labels += 1;
        }
    }
    return n_near_labels;
}

// The cost of a label in a place, given the places of the other labels (ignoring those not placed yet). Only the first
// `n_near_labels` of the `near_labels` may cost it something (see `collect_near_labels`), so only they are added, in
// order. The costs are never negative, so the sum only grows. It stops once the place can't win against the best place
// so far (`best_place_index`, which costs `best_cost`): when the sum is above the best cost, or equal to it for a later
// place. A best cost of infinity at `AFTER_ALL_PLACES` never stops it.
static double label_place_cost(const struct labels_placement *placement, unsigned label_index, unsigned place_index,
                               unsigned n_near_labels, double best_cost, int best_place_index) {
    const struct place *place = label_place(placement, label_index, place_index);
    bool is_tie_lost = (int)place_index > best_place_index;
    double cost = place->cost;
    unsigned near_index = 0;
    for (; near_index < n_near_labels; near_index += 1) {
        if (cost > best_cost || (is_tie_lost && cost == best_cost)) {
            break;
        }
        const struct place *other_place = current_place(placement, placement->near_labels[near_index]);
        if (may_places_cost(place, other_place)) {
            cost += labels_pair_cost(place, other_place);
        }
    }
    count_work((uint64_t)(near_index + 1) * PAIR_WORK_UNITS);
    return cost;
}

// Try a place of a label as its cheapest place (see `cheapest_label_place`). Ties go to the earlier place, and only a
// place cheaper than infinity counts.
static inline void try_place(const struct labels_placement *placement, unsigned label_index, unsigned place_index,
                             unsigned n_near_labels, struct place_choice *choice) {
    double cost = label_place_cost(placement, label_index, place_index, n_near_labels, choice->cost, choice->place);
    if (cost < choice->cost || (cost == choice->cost && (int)place_index < choice->place)) {
        choice->place = (int)place_index;
        choice->cost = cost;
    }
}

// The cheapest place of a label, given the places of the other labels (ignoring those not placed yet), its cost, and
// the cost of the first place it tries. Ties go to the earlier place, and only a place cheaper than infinity counts (-1
// if there is none, which valid inputs never give). The first place is any place: a cheap one makes the sums of the
// other places stop early.
static struct place_choice cheapest_label_place(struct labels_placement *placement, unsigned label_index,
                                                unsigned first_place) {
    unsigned n_near_labels = collect_near_labels(placement, label_index, &placement->labels[label_index].envelope);
    double first_cost =
        label_place_cost(placement, label_index, first_place, n_near_labels, __builtin_inf(), AFTER_ALL_PLACES);
    bool is_finite = first_cost < __builtin_inf();
    struct place_choice choice = {
        is_finite ? (int)first_place : -1,
        is_finite ? first_cost : __builtin_inf(),
        first_cost,
    };
    // The places are tried by their own costs. A place's sum starts at its own cost, so once that is above the best
    // cost, so are the sums of the later places.
    const unsigned *order = &placement->place_order[(size_t)label_index * placement->n_places];
    for (unsigned order_index = 0; order_index < placement->n_places; order_index += 1) {
        unsigned place_index = order[order_index];
        if (label_place(placement, label_index, place_index)->cost > choice.cost) {
            break;
        }
        if (place_index != first_place) {
            try_place(placement, label_index, place_index, n_near_labels, &choice);
        }
    }
    return choice;
}

// Set the envelope of the places a label tries in a joint move.
static void set_tried_envelope(struct labels_placement *placement, unsigned label_index) {
    struct label *label = &placement->labels[label_index];
    label->tried_envelope = empty_envelope();
    for (unsigned tried_index = 0; tried_index < placement->n_tried_places; tried_index += 1) {
        grow_envelope(&label->tried_envelope,
                      &label_place(placement, label_index, tried_place(placement, label_index, tried_index))->envelope);
    }
}

// Note that the places a label tries in a joint move may cost something to a label which moved from one place to
// another.
static void note_tried_costs(struct labels_placement *placement, unsigned label_index, const struct place *old_place,
                             const struct place *new_place) {
    unsigned first_tried_index = label_index * placement->n_tried_places;
    for (unsigned tried_index = 0; tried_index < placement->n_tried_places; tried_index += 1) {
        const struct place *place =
            label_place(placement, label_index, tried_place(placement, label_index, tried_index));
        if (may_places_cost(place, old_place) || may_places_cost(place, new_place)) {
            placement->are_tried_costs_stale[first_tried_index + tried_index] = true;
            placement->labels[label_index].changed_at = placement->n_moves;
        }
    }
}

// Move a label to a place, and note the changes this makes (see `struct labels_placement`). Only its neighbours may
// depend on its place.
static void move_label(struct labels_placement *placement, unsigned label_index, unsigned place_index) {
    struct label *label = &placement->labels[label_index];
    const struct place *old_place = current_place(placement, label_index);
    const struct place *new_place = label_place(placement, label_index, place_index);
    label->place = (int)place_index;
    set_tried_envelope(placement, label_index);
    placement->n_moves += 1;
    label->is_scan_stale = true;
    placement->are_tried_costs_stale[(size_t)label_index * placement->n_tried_places] = true;
    label->changed_at = placement->n_moves;

    unsigned n_neighbours = collect_neighbours(placement, label_index, placement->near_labels);
    for (unsigned neighbour_index = 0; neighbour_index < n_neighbours; neighbour_index += 1) {
        unsigned other_label_index = placement->near_labels[neighbour_index];
        struct label *other_label = &placement->labels[other_label_index];
        if (do_boxes_overlap(&other_label->envelope, &old_place->envelope) ||
            do_boxes_overlap(&other_label->envelope, &new_place->envelope)) {
            other_label->is_scan_stale = true;
        }
        if (do_boxes_overlap(&other_label->tried_envelope, &old_place->envelope) ||
            do_boxes_overlap(&other_label->tried_envelope, &new_place->envelope)) {
            note_tried_costs(placement, other_label_index, old_place, new_place);
        }
    }
}

// Whether two labels interact: they cost each other something in their current places, or one is in the way of one of
// the other's joint places. They don't if the envelopes of the places each tries in a joint move don't overlap.
static bool do_labels_interact(const struct labels_placement *placement, unsigned first_label_index,
                               unsigned second_label_index) {
    if (!do_boxes_overlap(&placement->labels[first_label_index].tried_envelope,
                          &placement->labels[second_label_index].tried_envelope)) {
        return false;
    }
    const struct place *first_place = current_place(placement, first_label_index);
    const struct place *second_place = current_place(placement, second_label_index);
    if (does_pair_cost(first_place, second_place)) {
        return true;
    }
    for (unsigned joint_index = 0; joint_index < placement->n_joint_places; joint_index += 1) {
        const struct place *place =
            label_place(placement, first_label_index, joint_place(placement, first_label_index, joint_index));
        if (does_pair_cost(place, second_place)) {
            return true;
        }
    }
    for (unsigned joint_index = 0; joint_index < placement->n_joint_places; joint_index += 1) {
        const struct place *place =
            label_place(placement, second_label_index, joint_place(placement, second_label_index, joint_index));
        if (does_pair_cost(first_place, place)) {
            return true;
        }
    }
    return false;
}

// The cost of each of the places a label tries in a joint move, without the cost of its pair with another label in its
// place (`other_place`).
static void tried_places_costs(struct labels_placement *placement, unsigned label_index,
                               const struct place *other_place, double *costs) {
    unsigned first_tried_index = label_index * placement->n_tried_places;
    unsigned n_near_labels = 0;
    bool are_near_labels_collected = false;
    for (unsigned tried_index = 0; tried_index < placement->n_tried_places; tried_index += 1) {
        if (placement->are_tried_costs_stale[first_tried_index + tried_index]) {
            placement->are_tried_costs_stale[first_tried_index + tried_index] = false;
            if (!are_near_labels_collected) {
                n_near_labels =
                    collect_near_labels(placement, label_index, &placement->labels[label_index].tried_envelope);
                are_near_labels_collected = true;
            }
            placement->tried_costs[first_tried_index + tried_index] =
                label_place_cost(placement, label_index, tried_place(placement, label_index, tried_index),
                                 n_near_labels, __builtin_inf(), AFTER_ALL_PLACES);
        }
    }
    count_work((uint64_t)placement->n_tried_places * PAIR_WORK_UNITS);
    for (unsigned tried_index = 0; tried_index < placement->n_tried_places; tried_index += 1) {
        const struct place *place =
            label_place(placement, label_index, tried_place(placement, label_index, tried_index));
        double cost = placement->tried_costs[first_tried_index + tried_index];
        costs[tried_index] = may_places_cost(place, other_place) ? cost - labels_pair_cost(place, other_place) : cost;
    }
}

// The cheapest pair of the places two labels try in a joint move, given the cost of each without their pair, as the
// indices of the places among those each tries. The current places come first, so they win ties. The pair's cost is
// never negative, so a pair of places whose own costs already reach the best can't win. Neither can any pair with a
// first place whose own cost and the cheapest own cost of the second label reach it.
static void cheapest_pair(const struct labels_placement *placement, unsigned first_label_index,
                          unsigned second_label_index, const double *first_costs, const double *second_costs,
                          unsigned *best_tried_indices) {
    unsigned n_tried_places = placement->n_tried_places;
    double best_cost = __builtin_inf();
    double cheapest_second_cost = __builtin_inf();
    for (unsigned tried_index = 0; tried_index < n_tried_places; tried_index += 1) {
        cheapest_second_cost = min_of(cheapest_second_cost, second_costs[tried_index]);
    }
    best_tried_indices[0] = 0;
    best_tried_indices[1] = 0;
    for (unsigned first_tried_index = 0; first_tried_index < n_tried_places; first_tried_index += 1) {
        double first_cost = first_costs[first_tried_index];
        if (first_cost + cheapest_second_cost >= best_cost) {
            continue;
        }
        const struct place *first_place =
            label_place(placement, first_label_index, tried_place(placement, first_label_index, first_tried_index));
        count_work((uint64_t)n_tried_places * PAIR_WORK_UNITS);
        for (unsigned second_tried_index = 0; second_tried_index < n_tried_places; second_tried_index += 1) {
            double cost = first_cost + second_costs[second_tried_index];
            if (cost < best_cost) {
                const struct place *second_place = label_place(
                    placement, second_label_index, tried_place(placement, second_label_index, second_tried_index));
                if (may_places_cost(first_place, second_place)) {
                    cost += labels_pair_cost(first_place, second_place);
                }
                if (cost < best_cost) {
                    best_cost = cost;
                    best_tried_indices[0] = first_tried_index;
                    best_tried_indices[1] = second_tried_index;
                }
            }
        }
    }
}

// The cost of a label in a place, given the places of the other labels but one (`other_label_index`). The costs are
// added in the order of `label_place_cost`.
static double label_place_cost_without(struct labels_placement *placement, unsigned label_index, unsigned place_index,
                                       unsigned other_label_index) {
    const struct place *place = label_place(placement, label_index, place_index);
    unsigned n_near_labels = collect_near_labels(placement, label_index, &place->envelope);
    count_work((uint64_t)n_near_labels * PAIR_WORK_UNITS);
    double cost = place->cost;
    for (unsigned near_index = 0; near_index < n_near_labels; near_index += 1) {
        unsigned near_label_index = placement->near_labels[near_index];
        if (near_label_index != other_label_index) {
            const struct place *other_place = current_place(placement, near_label_index);
            if (may_places_cost(place, other_place)) {
                cost += labels_pair_cost(place, other_place);
            }
        }
    }
    return cost;
}

// The cost of two labels in a pair of places, given the places of the other labels. Unlike the sums of
// `cheapest_pair`, its rounding doesn't depend on the current places of the two labels.
static double pair_places_cost(struct labels_placement *placement, unsigned first_label_index,
                               unsigned second_label_index, unsigned first_place_index, unsigned second_place_index) {
    const struct place *first_place = label_place(placement, first_label_index, first_place_index);
    const struct place *second_place = label_place(placement, second_label_index, second_place_index);
    double cost = label_place_cost_without(placement, first_label_index, first_place_index, second_label_index) +
                  label_place_cost_without(placement, second_label_index, second_place_index, first_label_index);
    if (may_places_cost(first_place, second_place)) {
        cost += labels_pair_cost(first_place, second_place);
    }
    return cost;
}

// Move two labels together to their cheapest pair of places, if it is cheaper than their current places. Each label
// tries its current place and its joint places. The cheapest pair is compared with the current places by
// `pair_places_cost`, so two pairs of places which cost the same never swap back and forth. Return whether they moved.
static bool move_labels_together(struct labels_placement *placement, unsigned first_label_index,
                                 unsigned second_label_index) {
    double first_costs[JOINT_PLACES_COUNT + 1] = {0.0};
    double second_costs[JOINT_PLACES_COUNT + 1] = {0.0};
    tried_places_costs(placement, first_label_index, current_place(placement, second_label_index), first_costs);
    tried_places_costs(placement, second_label_index, current_place(placement, first_label_index), second_costs);
    unsigned best_tried_indices[2];
    cheapest_pair(placement, first_label_index, second_label_index, first_costs, second_costs, best_tried_indices);
    unsigned best_first_place = tried_place(placement, first_label_index, best_tried_indices[0]);
    unsigned best_second_place = tried_place(placement, second_label_index, best_tried_indices[1]);
    bool did_first_move = (int)best_first_place != placement->labels[first_label_index].place;
    bool did_second_move = (int)best_second_place != placement->labels[second_label_index].place;
    if ((did_first_move || did_second_move) &&
        pair_places_cost(placement, first_label_index, second_label_index, best_first_place, best_second_place) >=
            pair_places_cost(placement, first_label_index, second_label_index,
                             (unsigned)placement->labels[first_label_index].place,
                             (unsigned)placement->labels[second_label_index].place)) {
        return false;
    }
    if (did_first_move) {
        move_label(placement, first_label_index, best_first_place);
    }
    if (did_second_move) {
        move_label(placement, second_label_index, best_second_place);
        return true;
    }
    return did_first_move;
}

// Whether a label goes before another by its number of clear places.
static bool has_fewer_clear_places(const void *context, unsigned label_index, unsigned other_label_index) {
    const struct label *labels = context;
    return labels[label_index].n_clear_places < labels[other_label_index].n_clear_places;
}

// Place the labels with the fewest clear places first, each in its cheapest place given those placed before it. Its
// cheapest place by its own costs is tried first, so the other places' sums stop early.
static void place_greedily(struct labels_placement *placement) {
    unsigned n_labels = placement->n_labels;
    for (unsigned label_index = 0; label_index < n_labels; label_index += 1) {
        placement->label_order[label_index] = label_index;
    }
    merge_sort(placement->label_order, n_labels, placement->sort_buffer, has_fewer_clear_places, placement->labels);
    for (unsigned order_index = 0; order_index < n_labels; order_index += 1) {
        unsigned label_index = placement->label_order[order_index];
        int place = cheapest_label_place(placement, label_index, joint_place(placement, label_index, 0)).place;
        if (place < 0) {
            __builtin_trap(); // UNTESTED
        }
        placement->labels[label_index].place = place;
    }
}

// Move each label whose scan is stale to its cheapest place, if it is cheaper than its current place. Return whether
// any moved.
static bool move_labels_alone(struct labels_placement *placement) {
    bool did_move = false;
    for (unsigned label_index = 0; label_index < placement->n_labels; label_index += 1) {
        struct label *label = &placement->labels[label_index];
        if (label->is_scan_stale) {
            label->is_scan_stale = false;
            struct place_choice choice = cheapest_label_place(placement, label_index, (unsigned)label->place);
            if (choice.place < 0) {
                __builtin_trap(); // UNTESTED
            }
            if (choice.cost < choice.first_cost) {
                move_label(placement, label_index, (unsigned)choice.place);
                did_move = true;
            }
        }
    }
    return did_move;
}

// Move each pair of interacting labels together, if either changed since the pair was last tried. A pair of labels
// whose places and tried costs didn't change since then didn't move then, so it doesn't now. Only a label's neighbours
// may interact with it, and they are tried in ascending order. Return whether any moved.
static bool move_labels_together_all(struct labels_placement *placement) {
    bool did_move = false;
    for (unsigned first_label_index = 0; first_label_index < placement->n_labels; first_label_index += 1) {
        struct label *first_label = &placement->labels[first_label_index];
        int tried_at = first_label->joint_tried_at;
        first_label->joint_tried_at = placement->n_moves;
        unsigned n_neighbours = collect_neighbours(placement, first_label_index, placement->pair_neighbours);
        for (unsigned neighbour_index = 0; neighbour_index < n_neighbours; neighbour_index += 1) {
            unsigned second_label_index = placement->pair_neighbours[neighbour_index];
            if (second_label_index > first_label_index &&
                (first_label->changed_at > tried_at || placement->labels[second_label_index].changed_at > tried_at) &&
                do_labels_interact(placement, first_label_index, second_label_index) &&
                move_labels_together(placement, first_label_index, second_label_index)) {
                did_move = true;
            }
        }
    }
    return did_move;
}

SOMEGRAPHS_EXPORT(somegraphs_point_labels_workspace_size)
uint64_t somegraphs_point_labels_workspace_size(unsigned n_labels, unsigned n_places, unsigned n_markers) {
    struct labels_placement placement = {.n_labels = n_labels, .n_places = n_places, .n_markers = n_markers};
    struct arena arena = {NULL, 0};
    lay_out(&placement, &arena);
    return arena.n_bytes;
}

SOMEGRAPHS_EXPORT(somegraphs_place_point_labels)
void somegraphs_place_point_labels(unsigned n_labels, const double *x_per_label, const double *y_per_label,
                                   const double *standoff_per_label, const unsigned *shape_per_label, unsigned n_shapes,
                                   unsigned n_places, const int32_t *ax_per_place, const int32_t *ay_per_place,
                                   const double *cost_per_place, const double *half_width_per_shape,
                                   const double *half_height_per_shape, unsigned n_markers, const double *x_per_marker,
                                   const double *y_per_marker, const double *radius_per_marker, double plot_width,
                                   double plot_height, void *workspace, int32_t *ax_per_label, int32_t *ay_per_label) {
    if (n_labels == 0) {
        return;
    }
    if (n_places == 0) {
        __builtin_trap(); // UNTESTED
    }
    struct labels_placement placement = {
        .n_labels = n_labels,
        .x_per_label = x_per_label,
        .y_per_label = y_per_label,
        .standoff_per_label = standoff_per_label,
        .shape_per_label = shape_per_label,
        .n_places = n_places,
        .ax_per_place = ax_per_place,
        .ay_per_place = ay_per_place,
        .cost_per_place = cost_per_place,
        .half_width_per_shape = half_width_per_shape,
        .half_height_per_shape = half_height_per_shape,
        .n_markers = n_markers,
        .plot_width = plot_width,
        .plot_height = plot_height,
    };
    struct arena arena = {workspace, 0};
    lay_out(&placement, &arena);
    set_places(&placement, n_shapes);
    sort_markers(&placement, x_per_marker, y_per_marker, radius_per_marker);
    for (unsigned label_index = 0; label_index < n_labels; label_index += 1) {
        add_static_costs(&placement, label_index);
        sort_places(&placement, label_index);
        struct label *label = &placement.labels[label_index];
        label->place = -1;
        label->changed_at = 0;
        label->joint_tried_at = -1;
        label->is_scan_stale = true;
    }
    for (unsigned tried_index = 0; tried_index < n_labels * placement.n_tried_places; tried_index += 1) {
        placement.are_tried_costs_stale[tried_index] = true;
    }
    fill_label_grid(&placement);

    place_greedily(&placement);
    for (unsigned label_index = 0; label_index < n_labels; label_index += 1) {
        set_tried_envelope(&placement, label_index);
    }
    for (unsigned round = 0; round < MAX_ROUNDS; round += 1) {
        bool did_move = move_labels_alone(&placement);
        if (move_labels_together_all(&placement)) {
            did_move = true;
        }
        if (!did_move) {
            break;
        }
    }

    for (unsigned label_index = 0; label_index < n_labels; label_index += 1) {
        size_t position =
            ((size_t)shape_per_label[label_index] * n_places) + (unsigned)placement.labels[label_index].place;
        ax_per_label[label_index] = ax_per_place[position];
        ay_per_label[label_index] = ay_per_place[position];
    }
}
