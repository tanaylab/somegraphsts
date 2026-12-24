#include <stddef.h>
#include <stdint.h>

#include "internal.h"
#include "simd.h"
#include "somegraphs.h"

// The number of bins along each axis of the grid of the density.
#define N_BINS 256U

// The most bins of a Gaussian kernel on each side of its center. The grid reaches 4 bandwidths past the extreme points,
// so a bandwidth is at most (N_BINS - 1) / 8 bins, and 4 bandwidths are at most 128 bins.
#define MAX_KERNEL_RADIUS 128U

// The most values of a Gaussian kernel.
#define MAX_KERNEL_SIZE ((2U * MAX_KERNEL_RADIUS) + 1U)

// The natural log of 2, split so `LN2_HIGH` times a small integer is exact.
#define LN2_HIGH 6.93147180369123816490e-01
#define LN2_LOW 1.90821492927058770002e-10
#define LN2 0.69314718055994530942

// 1 over the natural log of 2.
#define LOG2_E 1.44269504088896340736

// A Float64's bits.
union float64_bits {
    double value;
    uint64_t bits;
};

// e to the power of `power`. The C sources link no libm, so this is the same natively and in WebAssembly. It reduces
// the power to `k ln 2 + r`, with `|r| <= ln 2 / 2`, sums the Taylor series of `e^r` to the 13th power, and scales it
// by `2^k`. Below -708 (where it is below the smallest normal Float64) it is 0, which changes no Float32 density. Its
// callers give no power above 0.
static double exp_of(double power) {
    if (power < -708.0) {
        return 0.0;
    }
    int k = (int)((power * LOG2_E) + (power < 0.0 ? -0.5 : 0.5));
    double r = (power - ((double)k * LN2_HIGH)) - ((double)k * LN2_LOW);
    double series = 1.0;
    for (int term = 13; term >= 1; term -= 1) {
        series = 1.0 + ((series * r) / (double)term);
    }
    union float64_bits two_to_k = {.bits = (uint64_t)(k + 1023) << 52U};
    return series * two_to_k.value;
}

// The natural log of a normal positive `value`. It splits the value to `m 2^e`, with `m` in `[sqrt(1/2), sqrt(2))`, and
// sums the series of `ln m = 2 atanh((m - 1) / (m + 1))` to the 23rd power.
static double log_of(double value) {
    union float64_bits split = {.value = value};
    int exponent = (int)((split.bits >> 52U) & 0x7FFU) - 1023;
    split.bits = (split.bits & 0x000FFFFFFFFFFFFFULL) | 0x3FF0000000000000ULL;
    double mantissa = split.value;
    if (mantissa > 1.41421356237309504880) {
        mantissa /= 2.0;
        exponent += 1;
    }
    double ratio = (mantissa - 1.0) / (mantissa + 1.0);
    double ratio_squared = ratio * ratio;
    double series = 0.0;
    for (int term = 23; term >= 1; term -= 2) {
        series = (1.0 / (double)term) + (ratio_squared * series);
    }
    return ((double)exponent * LN2) + (2.0 * ratio * series);
}

// Swap 2 values.
static void swap_values(double *values, unsigned left, unsigned right) {
    double value = values[left];
    values[left] = values[right];
    values[right] = value;
}

// The median of 3 values.
static double median_of_3(double first, double middle, double last) {
    if (first < middle) {
        if (middle < last) {
            return middle;
        }
        return first < last ? last : first;
    }
    if (first < last) {
        return first;
    }
    return middle < last ? last : middle;
}

// Partition the values from `low` up to `high` in three around a `pivot`: those below it, then those equal to it (from
// `*below` up to `*above`), then those above it.
static void partition(double *values, unsigned low, unsigned high, double pivot, unsigned *below, unsigned *above) {
    unsigned first_equal = low;
    unsigned index = low;
    unsigned first_above = high;
    while (index < first_above) {
        if (values[index] < pivot) {
            swap_values(values, first_equal, index);
            first_equal += 1;
            index += 1;
        } else if (values[index] > pivot) {
            first_above -= 1;
            swap_values(values, index, first_above);
        } else {
            index += 1;
        }
    }
    count_work(high - low);
    *below = first_equal;
    *above = first_above;
}

// The `rank`-th smallest of the values (from 0), reordering them so every value after its place is at least it. A
// three-way partition around the median of 3 values keeps runs of equal values from slowing it.
static double selected(double *values, unsigned n_values, unsigned rank) {
    unsigned low = 0;
    unsigned high = n_values;
    for (;;) {
        double pivot = median_of_3(values[low], values[low + ((high - low) / 2U)], values[high - 1U]);
        unsigned below;
        unsigned above;
        partition(values, low, high, pivot, &below, &above);
        if (rank < below) {
            high = below;
        } else if (rank >= above) {
            low = above;
        } else {
            return pivot;
        }
    }
}

// The quantile of the values at a `probability`, by linear interpolation between the 2 nearest ranks (Julia's
// `quantile`, R's type 7), reordering them. There are at least 2 values, and the probability is below 1, so the rank is
// below the last.
static double quantile(double *values, unsigned n_values, double probability) {
    double position = (double)(n_values - 1U) * probability;
    unsigned rank = (unsigned)position;
    double low_value = selected(values, n_values, rank);
    double high_value = values[rank + 1U];
    for (unsigned index = rank + 2U; index < n_values; index += 1) {
        if (values[index] < high_value) {
            high_value = values[index];
        }
    }
    return low_value + ((position - (double)rank) * (high_value - low_value));
}

// An axis of the grid of the density.
struct density_axis {
    // The coordinate of the first bin.
    double low;
    // The coordinates between 2 bins.
    double step;
    // The bandwidth, in bins.
    double sigma;
};

// The axis of the grid of the coordinates, with Silverman's rule of thumb for its bandwidth, as KernelDensity.jl's
// `default_bandwidth`: 0.9 times the smaller of the standard deviation and the interquartile range over 1.34, times the
// number of points to the power of -1/5. It reaches 4 bandwidths past the extreme points, as `kde_boundary` does.
// `values` is room for a copy of the coordinates.
static struct density_axis axis_of(const float *coordinates, unsigned n_points, double *values) {
    double minimum = (double)coordinates[0];
    double maximum = (double)coordinates[0];
    double sum = 0.0;
    for (unsigned point = 0; point < n_points; point += 1) {
        double coordinate = (double)coordinates[point];
        values[point] = coordinate;
        sum += coordinate;
        minimum = coordinate < minimum ? coordinate : minimum;
        maximum = coordinate > maximum ? coordinate : maximum;
    }
    double bandwidth = 0.9;
    if (n_points > 1U) {
        double mean = sum / (double)n_points;
        double sum_of_squares = 0.0;
        for (unsigned point = 0; point < n_points; point += 1) {
            double difference = values[point] - mean;
            sum_of_squares += difference * difference;
        }
        double variance_width = __builtin_sqrt(sum_of_squares / (double)(n_points - 1U));
        double quantile_width = (quantile(values, n_points, 0.75) - quantile(values, n_points, 0.25)) / 1.34;
        double width = variance_width < quantile_width ? variance_width : quantile_width;
        if (width == 0.0) {
            width = variance_width == 0.0 ? 1.0 : variance_width;
        }
        bandwidth = 0.9 * width * exp_of(-0.2 * log_of((double)n_points));
    }
    count_work(n_points);
    double low = minimum - (4.0 * bandwidth);
    double step = ((maximum + (4.0 * bandwidth)) - low) / (double)(N_BINS - 1U);
    struct density_axis axis = {low, step, bandwidth / step};
    return axis;
}

// The bin of a coordinate along an axis, and its fraction of the way to the next bin.
static unsigned bin_of(const struct density_axis *axis, float coordinate, double *fraction) {
    double position = ((double)coordinate - axis->low) / axis->step;
    unsigned bin = (unsigned)position;
    if (bin > N_BINS - 2U) {
        bin = N_BINS - 2U;
    }
    *fraction = position - (double)bin;
    return bin;
}

// The weights of a Gaussian kernel of a `sigma` in bins, from its center out to 4 sigmas. Return its radius, which is
// at most `MAX_KERNEL_RADIUS`.
static unsigned fill_kernel(double sigma, double *kernel) {
    unsigned radius = (unsigned)__builtin_ceil(4.0 * sigma);
    for (unsigned offset = 0; offset <= 2U * radius; offset += 1) {
        double distance = ((double)offset - (double)radius) / sigma;
        kernel[offset] = exp_of(-0.5 * distance * distance);
    }
    return radius;
}

// Blur a grid by a kernel along one of its axes, into another grid: `stride` is 1 along X and `N_BINS` along Y.
static void blur(const double *source_grid, const double *kernel, unsigned radius, unsigned stride,
                 double *target_grid) {
    unsigned other_stride = stride == 1U ? N_BINS : 1U;
    for (unsigned line = 0; line < N_BINS; line += 1) {
        for (unsigned bin = 0; bin < N_BINS; bin += 1) {
            unsigned first = bin < radius ? 0U : bin - radius;
            unsigned last = bin + radius < N_BINS ? bin + radius : N_BINS - 1U;
            double sum = 0.0;
            for (unsigned source = first; source <= last; source += 1) {
                sum += source_grid[(line * other_stride) + (source * stride)] * kernel[(source + radius) - bin];
            }
            target_grid[(line * other_stride) + (bin * stride)] = sum;
        }
    }
    count_work((uint64_t)N_BINS * N_BINS * ((2U * radius) + 1U));
}

// Lay out the workspace of the density (see `struct arena`).
static void lay_out(struct arena *arena, unsigned n_points, double **grid, double **blurred, double **x_kernel,
                    double **y_kernel, double **values) {
    *grid = take(arena, (uint64_t)N_BINS * N_BINS, sizeof(double));
    *blurred = take(arena, (uint64_t)N_BINS * N_BINS, sizeof(double));
    *x_kernel = take(arena, MAX_KERNEL_SIZE, sizeof(double));
    *y_kernel = take(arena, MAX_KERNEL_SIZE, sizeof(double));
    *values = take(arena, n_points, sizeof(double));
}

SOMEGRAPHS_EXPORT(somegraphs_points_density_workspace_size)
uint64_t somegraphs_points_density_workspace_size(unsigned n_points) {
    struct arena arena = {NULL, 0};
    double *grid;
    double *blurred;
    double *x_kernel;
    double *y_kernel;
    double *values;
    lay_out(&arena, n_points, &grid, &blurred, &x_kernel, &y_kernel, &values);
    return arena.n_bytes;
}

SOMEGRAPHS_EXPORT(somegraphs_points_density_f32)
void somegraphs_points_density_f32(const float *xs, const float *ys, unsigned n_points, void *workspace,
                                   float *densities) {
    if (n_points == 0U) {
        return;
    }
    struct arena arena = {workspace, 0};
    double *grid;
    double *blurred;
    double *x_kernel;
    double *y_kernel;
    double *values;
    lay_out(&arena, n_points, &grid, &blurred, &x_kernel, &y_kernel, &values);

    struct density_axis x_axis = axis_of(xs, n_points, values);
    struct density_axis y_axis = axis_of(ys, n_points, values);

    for (unsigned bin = 0; bin < N_BINS * N_BINS; bin += 1) {
        grid[bin] = 0.0;
    }
    for (unsigned point = 0; point < n_points; point += 1) {
        double x_fraction;
        double y_fraction;
        unsigned x_bin = bin_of(&x_axis, xs[point], &x_fraction);
        unsigned y_bin = bin_of(&y_axis, ys[point], &y_fraction);
        unsigned at = (y_bin * N_BINS) + x_bin;
        grid[at] += (1.0 - x_fraction) * (1.0 - y_fraction);
        grid[at + 1U] += x_fraction * (1.0 - y_fraction);
        grid[at + N_BINS] += (1.0 - x_fraction) * y_fraction;
        grid[at + N_BINS + 1U] += x_fraction * y_fraction;
    }
    count_work(n_points);

    unsigned x_radius = fill_kernel(x_axis.sigma, x_kernel);
    unsigned y_radius = fill_kernel(y_axis.sigma, y_kernel);
    blur(grid, x_kernel, x_radius, 1U, blurred);
    blur(blurred, y_kernel, y_radius, N_BINS, grid);

    float maximum = 0.0F;
    for (unsigned point = 0; point < n_points; point += 1) {
        double x_fraction;
        double y_fraction;
        unsigned x_bin = bin_of(&x_axis, xs[point], &x_fraction);
        unsigned y_bin = bin_of(&y_axis, ys[point], &y_fraction);
        unsigned at = (y_bin * N_BINS) + x_bin;
        double density =
            (grid[at] * (1.0 - x_fraction) * (1.0 - y_fraction)) + (grid[at + 1U] * x_fraction * (1.0 - y_fraction)) +
            (grid[at + N_BINS] * (1.0 - x_fraction) * y_fraction) + (grid[at + N_BINS + 1U] * x_fraction * y_fraction);
        densities[point] = (float)density;
        maximum = densities[point] > maximum ? densities[point] : maximum;
    }
    for (unsigned point = 0; point < n_points; point += 1) {
        densities[point] = (float)((double)densities[point] / (double)maximum);
    }
    count_work(n_points);
}
