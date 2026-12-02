/**
 * SomeGraphs.js: language-agnostic graphs.
 *
 * The graph structs are described by a single schema, the graphs are rendered (using Plotly) by this package, and the
 * heavy numeric work runs in WebAssembly compiled from C. Thin wrappers make this usable from Julia, Python and R.
 *
 * @document ../usage.md
 *
 * @packageDocumentation
 */

export { sum_float32 } from "./numerics.ts";
export * from "./schema/types.ts";
export {
    type IntegerArray,
    Matrix,
    type MatrixLayout,
    type MatrixOptions,
    type MatrixValues,
    type NumberArray,
    type NumbersInput,
} from "./schema_support.ts";
export { type Wire } from "./wire.ts";

/** The version of the SomeGraphs.js package. */
export const VERSION = "0.1.0";
