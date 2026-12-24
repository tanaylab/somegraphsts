// Fixed pseudo-random inputs for checking that the WebAssembly build gives the same bits as the native C build. This
// must generate the very same values and sizes as c/test/determinism_inputs.h. Run directly with the name of a C test,
// it prints the bit patterns of what the test's function gives for these inputs, in the same format as the test's
// `--print`.
import {
    banded_anti_robinson_order,
    cluster,
    type ClusteringLevel,
    gruvaeus_wainer_order,
    hash_bytes,
    type HeatmapSideInputs,
    type LabelPlaces,
    left_first_order,
    pairwise_distances,
    place_heatmap_arrays,
    place_point_labels_arrays,
    points_density,
    positions_order,
    r_compatible_order,
    sha2_digest,
    type SidePlacementArrays,
    slant,
    type SlantAxes,
    sum_float32,
    type TreeMerges,
} from "../src/numerics.ts";
import type { HeatmapLinkage, HeatmapMetric, OrderSource, TreeSource } from "../src/schema/types.ts";
import { Matrix } from "../src/schema_support.ts";

export const DETERMINISM_MAX_VALUES = 1000;
export const DETERMINISM_STEP = 37;

// The sizes of the matrices of the distances: each number of entries with each number of features.
const DETERMINISM_N_ENTRIES: readonly number[] = [1, 2, 7, 20];
const DETERMINISM_N_FEATURES: readonly number[] = [1, 2, 3, 4, 5, 37, 100];

// The metrics, in the order of the C `enum somegraphs_metric`.
const METRICS: readonly HeatmapMetric[] = ["EuclideanMetric", "CorrelationMetric", "CosineMetric", "ManhattanMetric"];

// A 32-bit linear congruential generator (Numerical Recipes constants). Each value uses the top 24 bits, which a
// Float32 holds exactly, scaled to [-1, 1).
export function determinism_inputs(n_values: number): Float32Array {
    const values = new Float32Array(n_values);
    let state = 12345;
    for (let index = 0; index < n_values; index += 1) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        values[index] = ((state >>> 8) / 16777216) * 2 - 1;
    }
    return values;
}

// The bit pattern of a Float64, as 16 hex digits.
function float64_bits_hex(value: number): string {
    const view = new DataView(new ArrayBuffer(8));
    view.setFloat64(0, value);
    return view.getBigUint64(0).toString(16).padStart(16, "0");
}

// The bit pattern of a Float32, as 8 hex digits.
function float32_bits_hex(value: number): string {
    const view = new DataView(new ArrayBuffer(4));
    view.setFloat32(0, value);
    return view.getUint32(0).toString(16).padStart(8, "0");
}

// Print the bit pattern of the sum of each input, as `test_sum --print` does.
async function print_sums(): Promise<void> {
    for (let n_values = 0; n_values <= DETERMINISM_MAX_VALUES; n_values += DETERMINISM_STEP) {
        console.log(`${String(n_values)} ${float64_bits_hex(await sum_float32(determinism_inputs(n_values)))}`);
    }
}

// Print the bit patterns of the distances of each metric for each size, as `test_distances --print` does.
async function print_distances(): Promise<void> {
    for (const metric of METRICS) {
        for (const n_entries of DETERMINISM_N_ENTRIES) {
            for (const n_features of DETERMINISM_N_FEATURES) {
                const values = determinism_inputs(n_entries * n_features);
                const distances = await pairwise_distances(values, n_entries, n_features, metric);
                const bits = Array.from(distances, (distance) => ` ${float32_bits_hex(distance)}`).join("");
                console.log(`${metric} ${String(n_entries)} ${String(n_features)}${bits}`);
            }
        }
    }
}

// The linkages, in the order of the C `enum somegraphs_linkage`.
const LINKAGES: readonly HeatmapLinkage[] = [
    "SingleLinkage",
    "AverageLinkage",
    "CompleteLinkage",
    "WardLinkage",
    "WardPreSquaredLinkage",
];

// The number of features of the entries whose Euclidean distances are clustered.
const CLUSTERED_N_FEATURES = 5;

// The levels of the groups of the entries, as in c/test/test_clustering.c. An order is a numbered group per entry.
interface Levels {
    readonly name: string;
    readonly groups: "named" | "numbered" | "order" | null;
    readonly subgroups: "named" | "numbered" | null;
}
const LEVELS: readonly Levels[] = [
    { name: "NoGroups", groups: null, subgroups: null },
    { name: "NamedGroups", groups: "named", subgroups: null },
    { name: "NumberedGroups", groups: "numbered", subgroups: null },
    { name: "Order", groups: "order", subgroups: null },
    { name: "NamedGroupsNamedSubgroups", groups: "named", subgroups: "named" },
    { name: "NamedGroupsNumberedSubgroups", groups: "named", subgroups: "numbered" },
    { name: "NumberedGroupsNamedSubgroups", groups: "numbered", subgroups: "named" },
    { name: "NumberedGroupsNumberedSubgroups", groups: "numbered", subgroups: "numbered" },
];

// The groups of the entries, as `group_code` of c/test/test_clustering.c gives them: the position of each entry in the
// order, or one of 3 groups (numbered in descending order).
function determinism_groups(levels: Levels, n_entries: number): ClusteringLevel | null {
    if (levels.groups === null) {
        return null;
    }
    const codes = new Int32Array(n_entries);
    for (let entry = 0; entry < n_entries; entry += 1) {
        const group = entry % 3;
        if (levels.groups === "order") {
            codes[entry] = (entry * 37) % n_entries;
        } else {
            codes[entry] = levels.groups === "numbered" ? 4 - 3 * group : group;
        }
    }
    return { codes, is_numbered: levels.groups !== "named" };
}

// The subgroups of the entries, as `subgroup_code` of c/test/test_clustering.c gives them: one of 2 (numbered in
// descending order), the same codes in every group.
function determinism_subgroups(levels: Levels, n_entries: number): ClusteringLevel | null {
    if (levels.subgroups === null) {
        return null;
    }
    const codes = new Int32Array(n_entries);
    for (let entry = 0; entry < n_entries; entry += 1) {
        const subgroup = Math.floor(entry / 3) % 2;
        codes[entry] = levels.subgroups === "numbered" ? 5 - 5 * subgroup : subgroup;
    }
    return { codes, is_numbered: levels.subgroups === "numbered" };
}

// Print the merges of each linkage and levels for each number of entries, as `test_clustering --print` does.
async function print_clusterings(): Promise<void> {
    for (const linkage of LINKAGES) {
        for (const levels of LEVELS) {
            for (const n_entries of DETERMINISM_N_ENTRIES) {
                const values = determinism_inputs(n_entries * CLUSTERED_N_FEATURES);
                const distances = await pairwise_distances(values, n_entries, CLUSTERED_N_FEATURES, "EuclideanMetric");
                const merges = await cluster(
                    distances,
                    n_entries,
                    linkage,
                    determinism_groups(levels, n_entries),
                    determinism_subgroups(levels, n_entries),
                );
                let line = `${linkage} ${levels.name} ${String(n_entries)}`;
                for (let merge = 0; merge < merges.lefts.length; merge += 1) {
                    line +=
                        ` ${String(merges.lefts[merge])} ${String(merges.rights[merge])}` +
                        ` ${String(merges.sizes[merge])} ${float32_bits_hex(merges.heights[merge] ?? Number.NaN)}`;
                }
                console.log(line);
            }
        }
    }
}

// The slants, in the order of the C `enum somegraphs_slant`, with their names in `test_slanting --print`.
const SLANTS: readonly (readonly [SlantAxes, string])[] = [
    ["rows", "Rows"],
    ["columns", "Columns"],
    ["rows_and_columns", "RowsAndColumns"],
    ["same", "Same"],
];

// The row and the column of the negative value, in the message of the error of `slant`.
const NEGATIVE_VALUE = /: the value at row (\d+), column (\d+) is negative$/;

// The line of a slant, as `print_slant` of c/test/test_slanting.c prints it: the result (-1, or the index of the first
// negative value), the order of the rows (in the same mode, of both axes), the order of the columns, and the spins.
async function slant_line(
    [axes, name]: readonly [SlantAxes, string],
    kind: string,
    values: Float32Array,
    n_rows: number,
    n_columns: number,
    is_pre_squared: boolean,
    other_positions: Uint32Array | null = null,
): Promise<string> {
    const line = `${name} ${kind} ${String(n_rows)} ${String(n_columns)}`;
    try {
        const orders = await slant(values, n_rows, n_columns, axes, is_pre_squared, other_positions);
        const columns = axes === "same" ? null : orders.columns;
        const rows_text = Array.from(orders.rows ?? [], (row) => ` ${String(row)}`).join("");
        const columns_text = Array.from(columns ?? [], (column) => ` ${String(column)}`).join("");
        return `${line} -1${rows_text} |${columns_text} | ${String(orders.n_spins[0])} ${String(orders.n_spins[1])}`;
    } catch (error) {
        const match = error instanceof Error ? NEGATIVE_VALUE.exec(error.message) : null;
        if (match === null) {
            throw error;
        }
        return `${line} ${String(Number(match[1]) * n_columns + Number(match[2]))}`;
    }
}

// Print the result, the orders and the spins of each slant for each size, as `test_slanting --print` does: of the
// values, of the values as pre-squared (which are negative), for a one-sided slant against the other axis in reverse,
// and of the absolute values as pre-squared.
async function print_slants(): Promise<void> {
    for (const slanted of SLANTS) {
        const axes = slanted[0];
        for (const n_rows of DETERMINISM_N_ENTRIES) {
            for (const n_columns of DETERMINISM_N_ENTRIES) {
                if (axes === "same" && n_rows !== n_columns) {
                    continue;
                }
                const values = determinism_inputs(n_rows * n_columns);
                console.log(await slant_line(slanted, "Squared", values, n_rows, n_columns, false));
                console.log(await slant_line(slanted, "Negative", values, n_rows, n_columns, true));
                if (axes === "rows" || axes === "columns") {
                    const n_others = axes === "rows" ? n_columns : n_rows;
                    const reversed = Uint32Array.from({ length: n_others }, (_, other) => n_others - 1 - other);
                    console.log(await slant_line(slanted, "Reversed", values, n_rows, n_columns, false, reversed));
                }
                const absolute_values = values.map((value) => Math.abs(value));
                console.log(await slant_line(slanted, "PreSquared", absolute_values, n_rows, n_columns, true));
            }
        }
    }
}

// The levels of the positions orders, as in c/test/test_orders.c, and whether the leaves have targets.
interface PositionsLevels extends Levels {
    readonly has_targets: boolean;
}
const POSITIONS_LEVELS: readonly PositionsLevels[] = [
    { name: "NoTargets", has_targets: false, groups: null, subgroups: null },
    { name: "Targets", has_targets: true, groups: null, subgroups: null },
    { name: "TargetsNamedGroups", has_targets: true, groups: "named", subgroups: null },
    { name: "TargetsNumberedGroups", has_targets: true, groups: "numbered", subgroups: null },
    { name: "NumberedGroupsNumberedSubgroups", has_targets: false, groups: "numbered", subgroups: "numbered" },
    { name: "TargetsNamedGroupsNumberedSubgroups", has_targets: true, groups: "named", subgroups: "numbered" },
    { name: "TargetsNumberedGroupsNamedSubgroups", has_targets: true, groups: "numbered", subgroups: "named" },
];

// The merges of the determinism inputs of some entries, clustered by Ward's linkage of their Euclidean distances, with
// the levels.
async function determinism_tree(n_entries: number, n_features: number, levels: Levels): Promise<TreeMerges> {
    const values = determinism_inputs(n_entries * n_features);
    const distances = await pairwise_distances(values, n_entries, n_features, "EuclideanMetric");
    return cluster(
        distances,
        n_entries,
        "WardLinkage",
        determinism_groups(levels, n_entries),
        determinism_subgroups(levels, n_entries),
    );
}

// An order, as the C tests print it.
function order_text(order: Uint32Array): string {
    return Array.from(order, (leaf) => ` ${String(leaf)}`).join("");
}

// Print the Gruvaeus-Wainer order of each metric for each size of the determinism inputs, and the banded anti-Robinson
// order which starts from it, as `test_orders --print` does.
async function print_reorders(n_entries: number): Promise<void> {
    for (const metric of METRICS) {
        for (const n_features of DETERMINISM_N_FEATURES) {
            const merges = await determinism_tree(n_entries, n_features, LEVELS[0] as Levels);
            const order = await left_first_order(merges, n_entries);
            const values = determinism_inputs(n_entries * n_features);
            const reordered = await gruvaeus_wainer_order(merges, n_entries, order, values, n_features, metric);
            const sizes = `${String(n_entries)} ${String(n_features)}`;
            console.log(`GruvaeusWainer ${metric} ${sizes}${order_text(reordered.order)}`);
            const banded = await banded_anti_robinson_order(
                reordered,
                n_entries,
                reordered.order,
                values,
                n_features,
                metric,
            );
            console.log(`BandedAntiRobinson ${metric} ${sizes}${order_text(banded.order)}`);
        }
    }
}

// Print the orders of the trees of the determinism inputs, as `test_orders --print` does: the left-first and R orders,
// the Gruvaeus-Wainer and the banded anti-Robinson orders of each metric, and the positions order (from the left-first
// order) with each levels. The targets of the leaves are (37 times each leaf) modulo the number of entries.
async function print_orders(): Promise<void> {
    for (const n_entries of DETERMINISM_N_ENTRIES) {
        const merges = await determinism_tree(n_entries, CLUSTERED_N_FEATURES, LEVELS[0] as Levels);
        console.log(`LeftFirst ${String(n_entries)}${order_text(await left_first_order(merges, n_entries))}`);
        console.log(
            `RCompatible ${String(n_entries)}${order_text((await r_compatible_order(merges, n_entries)).order)}`,
        );
        await print_reorders(n_entries);
        for (const levels of POSITIONS_LEVELS) {
            const leveled_merges = await determinism_tree(n_entries, CLUSTERED_N_FEATURES, levels);
            const targets = Uint32Array.from({ length: n_entries }, (_, entry) => (entry * 37) % n_entries);
            const { order } = await positions_order(
                leveled_merges,
                n_entries,
                await left_first_order(leveled_merges, n_entries),
                levels.has_targets ? targets : null,
                determinism_groups(levels, n_entries),
                determinism_subgroups(levels, n_entries),
            );
            console.log(`Positions ${levels.name} ${String(n_entries)}${order_text(order)}`);
        }
    }
}

// The inputs of a side of a heatmap with sources, Ward's linkage and the Euclidean metric, and nothing else given, as
// `reset_side` of c/test/test_placement.c sets them.
function determinism_side(tree_source: TreeSource | null, order_source: OrderSource): HeatmapSideInputs {
    return {
        tree_source,
        order_source,
        linkage: "WardLinkage",
        metric: "EuclideanMetric",
        arrange_by: null,
        mask: null,
        is_hidden_included: true,
        given_order: null,
        groups: null,
        subgroups: null,
        given_tree: null,
    };
}

// The sides of each printed case of a square heatmap of some entries, as `set_printed_case` of
// c/test/test_placement.c sets them.
function determinism_placement_sides(
    case_name: string,
    n_entries: number,
): { readonly rows: HeatmapSideInputs; readonly columns: HeatmapSideInputs } {
    const mask = Array.from({ length: n_entries }, (_, entry) => entry % 3 !== 1);
    const given_order = Uint32Array.from({ length: n_entries }, (_, entry) => (entry * 37) % n_entries);
    const codes = Int32Array.from({ length: n_entries }, (_, entry) => [4, 1, 0][entry % 3] as number);
    switch (case_name) {
        case "ClusteredBoth":
            return {
                rows: determinism_side("ClusteredTree", "GruvaeusWainerTreeReorder"),
                columns: determinism_side("ClusteredTree", "GruvaeusWainerTreeReorder"),
            };
        case "CorrelationR":
            return {
                rows: {
                    ...determinism_side("ClusteredTree", "RCompatibleTreeReorder"),
                    linkage: "AverageLinkage",
                    metric: "CorrelationMetric",
                },
                columns: determinism_side(null, "EntryOrder"),
            };
        case "SlantedAroundMasked":
            return {
                rows: { ...determinism_side("OrderTree", "SlantedOrder"), mask, is_hidden_included: false },
                columns: { ...determinism_side("ClusteredTree", "GivenOrder"), given_order },
            };
        case "JointSlant":
            return { rows: determinism_side(null, "SlantedOrder"), columns: determinism_side(null, "SlantedOrder") };
        case "SameSlant":
            return {
                rows: determinism_side("ClusteredTree", "SlantedOrder"),
                columns: determinism_side(null, "SameOrder"),
            };
        default:
            return {
                rows: {
                    ...determinism_side("ClusteredTree", "GivenOrder"),
                    given_order,
                    groups: { codes, is_numbered: true },
                },
                columns: determinism_side("SameTree", "GruvaeusWainerTreeReorder"),
            };
    }
}

// The order and the tree (if any) of a side, as `print_side` of c/test/test_placement.c prints them.
function placed_side_text(placed: SidePlacementArrays): string {
    let text = ` |${order_text(placed.order)}`;
    const tree = placed.tree;
    if (tree !== null) {
        text += " :";
        for (let merge = 0; merge < tree.lefts.length; merge += 1) {
            text +=
                ` ${String(tree.lefts[merge])} ${String(tree.rights[merge])} ${String(tree.sizes[merge])}` +
                ` ${float32_bits_hex(tree.heights[merge] ?? Number.NaN)}`;
        }
    }
    return text;
}

// The failure of a placement, in the message of the error of `place_heatmap_arrays`: the side, and the index of the
// negative value.
const PLACEMENT_FAILURE = /of the heatmap (rows|columns): the value at index (\d+) is negative$/;

// The value of `SOMEGRAPHS_NEGATIVE_WEIGHT_FAILURE` of the C `enum somegraphs_placement_failure`.
const NEGATIVE_WEIGHT_FAILURE = 1;

// Print the result and the placement of each printed case of each size of the determinism inputs, as
// `test_placement --print` does. A failure is the C `enum somegraphs_placement_failure`, the side and the index.
async function print_placements(): Promise<void> {
    const case_names = [
        "ClusteredBoth",
        "CorrelationR",
        "SlantedAroundMasked",
        "JointSlant",
        "SameSlant",
        "GroupsSameTree",
    ];
    for (const case_name of case_names) {
        for (const n_entries of DETERMINISM_N_ENTRIES) {
            const entries = new Matrix({
                values: determinism_inputs(n_entries * n_entries),
                rows: n_entries,
                columns: n_entries,
            });
            const line = `${case_name} ${String(n_entries)}`;
            try {
                const placed = await place_heatmap_arrays({
                    entries,
                    ...determinism_placement_sides(case_name, n_entries),
                });
                console.log(`${line} 0${placed_side_text(placed.rows)}${placed_side_text(placed.columns)}`);
            } catch (error) {
                const match = error instanceof Error ? PLACEMENT_FAILURE.exec(error.message) : null;
                if (match === null) {
                    throw error;
                }
                console.log(
                    `${line} ${String(NEGATIVE_WEIGHT_FAILURE)} ${match[1] === "rows" ? "0" : "1"} ${String(match[2])}`,
                );
            }
        }
    }
}

// The numbers of the shapes and of the places of each shape of the printed placements of labels, as in
// c/test/test_label_placement.c.
const PRINTED_SHAPES_COUNT = 3;
const PRINTED_PLACES_COUNT = 48;

// A 32-bit linear congruential generator (Numerical Recipes constants), as `random_below` of the C tests: a random
// number below a bound.
function random_below(state: { value: number }, bound: number): number {
    state.value = (Math.imul(state.value, 1664525) + 1013904223) >>> 0;
    return Math.floor(((state.value >>> 8) * bound) / 16777216);
}

// Print the offsets of the labels of the printed case of each number of labels, as `test_label_placement --print`
// does, which generates the same case (see `set_printed_case` there).
function print_label_placements(): void {
    for (const n_labels of DETERMINISM_N_ENTRIES) {
        const state = { value: 12345 };
        const places_per_shape: LabelPlaces[] = [];
        for (let shape = 0; shape < PRINTED_SHAPES_COUNT; shape += 1) {
            const half_width = 2 + random_below(state, 80) / 4;
            const half_height = 2 + random_below(state, 40) / 4;
            const places = {
                half_width,
                half_height,
                ax_per_place: new Int32Array(PRINTED_PLACES_COUNT),
                ay_per_place: new Int32Array(PRINTED_PLACES_COUNT),
                cost_per_place: new Float64Array(PRINTED_PLACES_COUNT),
            };
            for (let place = 0; place < PRINTED_PLACES_COUNT; place += 1) {
                places.ax_per_place[place] = random_below(state, 161) - 80;
                places.ay_per_place[place] = random_below(state, 161) - 80;
                if (places.ax_per_place[place] === 0 && places.ay_per_place[place] === 0) {
                    places.ay_per_place[place] = 1;
                }
                places.cost_per_place[place] = random_below(state, 400) / 8;
            }
            places_per_shape.push(places);
        }
        const x_per_label: number[] = [];
        const y_per_label: number[] = [];
        const standoff_per_label: number[] = [];
        const shape_per_label: number[] = [];
        for (let label = 0; label < n_labels; label += 1) {
            x_per_label.push(random_below(state, 800) / 4);
            y_per_label.push(random_below(state, 600) / 4);
            standoff_per_label.push(random_below(state, 16) / 2);
            shape_per_label.push(random_below(state, PRINTED_SHAPES_COUNT));
        }
        const x_per_marker: number[] = [];
        const y_per_marker: number[] = [];
        const radius_per_marker: number[] = [];
        for (let marker = 0; marker < 2 * n_labels; marker += 1) {
            x_per_marker.push(random_below(state, 800) / 4);
            y_per_marker.push(random_below(state, 600) / 4);
            radius_per_marker.push(random_below(state, 40) / 4);
        }
        const [ax_per_label, ay_per_label] = place_point_labels_arrays({
            x_per_label,
            y_per_label,
            standoff_per_label,
            shape_per_label,
            places_per_shape,
            x_per_marker,
            y_per_marker,
            radius_per_marker,
            plot_width: 200,
            plot_height: 150,
        });
        const offsets = Array.from(ax_per_label, (ax, label) => ` ${String(ax)} ${String(ay_per_label[label])}`);
        console.log(`Labels ${String(n_labels)}${offsets.join("")}`);
    }
}

// Print the hash of the first bytes of the inputs, for each number of bytes, as `test_hash --print` does.
function print_hashes(): void {
    const values = determinism_inputs(DETERMINISM_MAX_VALUES);
    for (let n_bytes = 0; n_bytes <= DETERMINISM_MAX_VALUES; n_bytes += DETERMINISM_STEP) {
        const hash = hash_bytes(new Uint8Array(values.buffer, 0, n_bytes));
        console.log(`${String(n_bytes)} ${hash.toString(16).padStart(16, "0")}`);
    }
}

// Print the digests of SHA-256, SHA-384 and SHA-512 of the first bytes of the inputs, for each number of bytes, as
// `test_sha2 --print` does.
function print_digests(): void {
    const values = determinism_inputs(DETERMINISM_MAX_VALUES);
    for (let n_bytes = 0; n_bytes <= DETERMINISM_MAX_VALUES; n_bytes += DETERMINISM_STEP) {
        for (const n_bits of [256, 384, 512]) {
            const digest = sha2_digest(new Uint8Array(values.buffer, 0, n_bytes), n_bits);
            const text = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
            console.log(`${String(n_bytes)} ${String(n_bits)} ${text}`);
        }
    }
}

// Print the bit patterns of the densities of each number of points, as `test_density --print` does. The Xs are the
// first half of the inputs, and the Ys are their second half.
function print_densities(): void {
    for (let n_points = 0; n_points <= DETERMINISM_MAX_VALUES; n_points += DETERMINISM_STEP) {
        const values = determinism_inputs(2 * n_points);
        const densities = points_density(values.subarray(0, n_points), values.subarray(n_points));
        console.log([String(n_points), ...Array.from(densities, float32_bits_hex)].join(" "));
    }
}

if (import.meta.main) {
    const [test_name, ...extra] = process.argv.slice(2);
    if (test_name === "test_sum" && extra.length === 0) {
        await print_sums();
    } else if (test_name === "test_distances" && extra.length === 0) {
        await print_distances();
    } else if (test_name === "test_clustering" && extra.length === 0) {
        await print_clusterings();
    } else if (test_name === "test_orders" && extra.length === 0) {
        await print_orders();
    } else if (test_name === "test_slanting" && extra.length === 0) {
        await print_slants();
    } else if (test_name === "test_placement" && extra.length === 0) {
        await print_placements();
    } else if (test_name === "test_label_placement" && extra.length === 0) {
        print_label_placements();
    } else if (test_name === "test_hash" && extra.length === 0) {
        print_hashes();
    } else if (test_name === "test_sha2" && extra.length === 0) {
        print_digests();
    } else if (test_name === "test_density" && extra.length === 0) {
        print_densities();
    } else {
        throw new Error(
            "usage: node ts/test/determinism.ts " +
                "test_sum|test_distances|test_clustering|test_orders|test_slanting|test_placement|" +
                "test_label_placement|test_hash|test_sha2|test_density",
        );
    }
}
