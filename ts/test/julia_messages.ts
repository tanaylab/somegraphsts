// The messages of SomeGraphs.jl's invalid graphs, as ours: the same text, with each path in our form (0-based indices,
// and our fields). The few messages which differ more are listed, each with its reason.

/** A message of ours which differs from SomeGraphs.jl's by more than its paths. */
export interface MessageDifference {
    /** Our message. */
    readonly message: string;
    /** Our path of the problem. */
    readonly path: string;
    /** Why it differs. */
    readonly reason: string;
}

// Why a message which names no field differs.
const NO_FIELD_REASON =
    "SomeGraphs.jl's message names no field. Ours names the field where it belongs in the sentence.";

// Why a message of a value of an integer matrix differs.
const INTEGER_MATRIX_REASON =
    "SomeGraphs.jl's test gives an Int64 matrix, whose value its message writes as an integer. The wire has no " +
    "64-bit integer dtype, so the fixture holds the matrix as float64. Ours writes its value as SomeGraphs.jl " +
    "writes a Float64.";

// Why a message of a null value differs.
const NULL_REASON = "SomeGraphs.jl writes Julia's `nothing`. Ours writes the schema's `null`.";

/** Our messages which differ from those of SomeGraphs.jl by more than their paths, by the names of their fixtures. */
export const MESSAGE_DIFFERENCES: Readonly<Record<string, MessageDifference>> = {
    "heatmaps.annotations.automatic.empty.!color": {
        message:
            "empty graph.data.rows.annotations[0].values.vector[1]\n" +
            "for graph.data.rows.annotations[0].colors.palette.empty_color: null",
        path: "graph.data.rows.annotations[0].values.vector[1]",
        reason: NULL_REASON,
    },
    "heatmaps.invalid.layout.metric": {
        message:
            "can't specify heatmap graph.configuration.columns.metric\n" +
            "without graph.configuration.columns.tree_source: ClusteredTree or OrderTree\n" +
            "or graph.configuration.columns.order_source: BandedAntiRobinsonTreeReorder or GruvaeusWainerTreeReorder",
        path: "graph.configuration.columns.metric",
        reason:
            "A Gruvaeus-Wainer or banded anti-Robinson order of a given or copied tree uses the metric too. " +
            "SomeGraphs.jl rejects such an order, so its message names only the built trees.",
    },
    "heatmaps.invalid.slant.pre_squared.arrange_by": {
        message:
            "too low graph.data.rows.arrangement.arrange_by[1, 1]: -4.0\n" +
            "is not at least: 0\n" +
            "when using graph.configuration.rows.order_source: SlantedPreSquaredOrder",
        path: "graph.data.rows.arrangement.arrange_by[1, 1]",
        reason: INTEGER_MATRIX_REASON,
    },
    "heatmaps.invalid.slant.pre_squared.entries": {
        message:
            "too low graph.data.entries.matrix[1, 1]: -6.0\n" +
            "is not at least: 0\n" +
            "when using graph.configuration.rows.order_source: SlantedPreSquaredOrder",
        path: "graph.data.entries.matrix[1, 1]",
        reason: INTEGER_MATRIX_REASON,
    },
    "points.automatic.empty.!color": {
        message:
            "empty graph.data.points.colors.vector[1]\n" +
            "for graph.configuration.points.colors.palette.empty_color: null",
        path: "graph.data.points.colors.vector[1]",
        reason: NULL_REASON,
    },
    "points.edges.continuous": {
        message: "continuous colors for graph.data.edges.colors.vector are not implemented",
        path: "graph.data.edges.colors.vector",
        reason: NO_FIELD_REASON,
    },
    "points.invalid.continuous.explicit": {
        message: "continuous colors for graph.configuration.edges.colors.palette are not implemented",
        path: "graph.configuration.edges.colors.palette",
        reason: NO_FIELD_REASON,
    },
    "points.invalid.continuous.named": {
        message: "continuous colors for graph.configuration.edges.colors.palette are not implemented",
        path: "graph.configuration.edges.colors.palette",
        reason: NO_FIELD_REASON,
    },
    "series_bars.invalid.title": {
        message:
            "can't specify both graph.data.series[*].values.title and graph.data.series[*].name\n" +
            "together with graph.configuration.sub_graphs.separate",
        path: "graph.data.series",
        reason: "The message names a field of every series (`series[*]`). The path is of the series.",
    },
};

// The fields of a Box, in the order of the entries of SomeGraphs.jl's tuple of a box.
const BOX_FIELDS = ["x0", "x1", "y0", "y1"];

/** A part of a path whose field differs between SomeGraphs.jl and the schema, after the indices are made 0-based. */
interface JuliaRename {
    /** The part of SomeGraphs.jl's path. */
    readonly julia: RegExp;
    /** Our part, given SomeGraphs.jl's part and the index it holds. */
    readonly ours: (julia_part: string, index: string) => string;
    /** Why the field differs. */
    readonly reason: string;
}

/** The parts of paths whose fields differ between SomeGraphs.jl and the schema. */
export const JULIA_RENAMES: readonly JuliaRename[] = [
    {
        julia: /\.selection\.box\[([0-3])\]/,
        ours: (_julia_part, index) => `.selection.box.${String(BOX_FIELDS[Number(index)])}`,
        reason:
            "SomeGraphs.jl's box is a tuple of the minimal X, the maximal X, the minimal Y and the maximal Y. The " +
            "schema's is a Box (see differences.json), whose fields are in the same order.",
    },
];

/** The renames which some message used, so a test can check that each is needed. */
export const USED_RENAMES = new Set<JuliaRename>();

// A path of a graph in a message, with the paths (relative to its parent) which it is combined with by `&` (e.g.
// `graph.data.bars.mask & series[2].bars.mask`).
const JULIA_PATH = /graph(?:\.\w+|\[[\d, ]+\])*(?: & \w+(?:\.\w+|\[[\d, ]+\])*)*/g;

// An expression of SomeGraphs.jl which starts with an entry of a vector, written after the vector's path (e.g.
// `graph.data.x.vector.([6] + `).
const JULIA_ENTRY_EXPRESSION = /(graph(?:\.\w+|\[[\d, ]+\])*)\.\((\[[\d, ]+\]) \+ /g;

// The (1-based) indices in a path.
const JULIA_INDICES = /\[([\d, ]+)\]/g;

/**
 * Our message for a message of SomeGraphs.jl: the same text, without the exception's type, with each path in our form.
 * An expression which starts with an entry of a vector starts with the entry's own path, as ours do (e.g.
 * `graph.data.x.vector.([6] + ...)` is `(graph.data.x.vector[5] + ...)`).
 *
 * @param julia_message The message, as Julia's `showerror` shows the exception.
 * @returns Our message.
 */
export function our_message_of(julia_message: string): string {
    return julia_message
        .replace(/^ArgumentError: /, "")
        .replaceAll(JULIA_ENTRY_EXPRESSION, "($1$2 + ")
        .replaceAll(JULIA_PATH, our_path_of);
}

// Our form of a path of SomeGraphs.jl: with 0-based indices, and renamed fields.
function our_path_of(julia_path: string): string {
    let path = julia_path.replaceAll(
        JULIA_INDICES,
        (_indices, indices: string) =>
            `[${indices
                .split(", ")
                .map((index) => String(Number(index) - 1))
                .join(", ")}]`,
    );
    for (const rename of JULIA_RENAMES) {
        if (rename.julia.test(path)) {
            path = path.replace(rename.julia, rename.ours);
            USED_RENAMES.add(rename);
        }
    }
    return path;
}

// The first path of a graph in a message. A parenthesized expression after the path is of its first operand, e.g.
// `x_axis.scale.log_base` in `graph.configuration.(x_axis.scale.log_base == y_axis.scale.log_base)`.
const FIRST_PATH = /graph((?:\.\w+|\[[^\]]+\])*)(?:\.\(([\w.]+(?:\[[^\]]+\])*))?/;

/**
 * The path of the problem of a message of ours: its first path.
 *
 * @param message The message.
 * @returns The path.
 */
export function message_path(message: string): string {
    const match = FIRST_PATH.exec(message);
    if (match === null) {
        throw new Error(`no path in the message: ${message}`);
    }
    const [, fields = "", operand] = match;
    return operand === undefined ? `graph${fields}` : `graph${fields}.${operand}`;
}
