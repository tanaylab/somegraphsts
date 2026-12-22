/**
 * somegraphsts: language-agnostic graphs.
 *
 * The graph structs are described by a single schema, the graphs are rendered (using Plotly) by this package, and the
 * heavy numeric work runs in WebAssembly compiled from C. Thin wrappers make this usable from Julia, Python and R.
 *
 * @document ../usage.md
 *
 * @packageDocumentation
 */

// The types of plotly.js's modules which the renderer imports, of PDFKit's modules which the PDF code imports, and of
// HarfBuzz's subsetter which the subsetter code imports. The declarations bundler only reads the entry's imports.
// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- they are ambient declarations.
/// <reference path="./render/plotly.d.ts" />
// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- they are ambient declarations.
/// <reference path="./render/pdfkit.d.ts" />
// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- they are ambient declarations.
/// <reference path="./render/harfbuzz_subset.d.ts" />

import { compile_graph } from "./render/graphs.ts";
import { place_heatmap } from "./render/heatmap_placement.ts";
import { render_figure, render_graph, save_graph } from "./render/rendering.ts";
import { set_renderer } from "./renderer.ts";

export { announce_draw, beat, count_work } from "./heartbeats.ts";
export { sum_float32 } from "./numerics.ts";
export { fetched_font, figure_fonts, FontLoadError, load_fonts, used_fonts } from "./render/bundled_fonts.ts";
export { is_specified_field, type PlotlyFigure, type PlotlyObject } from "./render/common.ts";
export { svg_to_pdf, svg_to_png, svg_with_fonts } from "./render/drawings.ts";
// TODOX: `graph_to_figure` and its options stay exported only for the browser specs, which check by it what
// `show_graph` draws.
export { type DrawnGraph, graph_to_figure, type GraphToFigureOptions, is_relevant_field } from "./render/graphs.ts";
export { place_heatmap } from "./render/heatmap_placement.ts";
export {
    type ModeBarIcon,
    type ModeBarOptions,
    show_mode_bar,
    type ShownGraphButton,
    type ShownModeBar,
} from "./render/mode_bar.ts";
export { base64, base64_bytes, page_message, page_message_wire } from "./render/pages.ts";
export {
    Drawing,
    type DrawingOptions,
    figure_graph_kind,
    GraphFigure,
    type GraphFigureOptions,
    type GraphKind,
} from "./render/results.ts";
export { type FigureDefaultsOptions, set_figure_defaults } from "./render/saves.ts";
export {
    type PlotlyLibrary,
    show_error,
    show_graph,
    type ShowGraphOptions,
    type ShownGraph,
} from "./render/show_graph.ts";
export { show_page } from "./render/show_page.ts";
export { set_text_measurer, type TextMeasurer } from "./render/text_widths.ts";
export { InvalidGraphError, type Where } from "./render/validations.ts";
export {
    type CompileOptions,
    type DrawingSaveOptions,
    type FigureRenderOptions,
    type RenderOptions,
    type SaveOptions,
} from "./renderer.ts";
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
export {
    add_hovers,
    type ConfigurationLeaf,
    copy_annotations,
    copy_arrangement,
    copy_configuration,
    copy_entities,
    copy_side,
    type CopyAnnotationsOptions,
    type CopyArrangementOptions,
    type CopyConfigurationOptions,
    type CopyEntitiesOptions,
    type CopySideOptions,
    type DataLeaf,
    type DataOptions,
    get_matrix_names_data,
    get_vector_names_data,
    type MatrixDataLeaf,
    type MatrixNames,
    put_arrangement_data,
    put_entities_data,
    put_matrix_data,
    put_matrix_names_data,
    put_placement,
    put_vector_data,
    put_vector_mask_data,
    put_vector_names_data,
    put_vector_order_data,
    put_vector_tree_data,
    type PutMatrixNamesDataOptions,
    type Sink,
    type Sinks,
    type VectorDataLeaf,
    type VectorDataOptions,
    visit_configuration_sinks,
    visit_data_sinks,
} from "./sources.ts";
export {
    fill_template,
    type FillTemplateOptions,
    TemplateError,
    type TemplateNames,
    type TemplateParameters,
    type TemplatePart,
    type TemplatePurpose,
    type TemplateValue,
} from "./template_filler.ts";
export {
    type AxisConfigurationFields,
    type AxisVectorFields,
    type ColorsConfigurationFields,
    type ColorsVectorFields,
    HeatmapSide,
    type IndexOptions,
    type MatrixConfigurationFields,
    type MatrixDataFields,
    type MatrixFields,
    PartFields,
    type PartRole,
    type PartShape,
    type SizesConfigurationFields,
    type SizesVectorFields,
    type VectorConfigurationFields,
    type VectorDataFields,
    type VectorFields,
} from "./views.ts";
export { type Wire, type WireOptions } from "./wire.ts";

/** The version of the somegraphsts package. */
export const VERSION = "0.1.0";

// The graph objects call the renderer through the renderer module.
set_renderer({ compile: compile_graph, render: render_graph, save: save_graph, render_figure, place_heatmap });
