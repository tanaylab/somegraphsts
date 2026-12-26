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

import { set_graph_operations } from "./graph_operations.ts";
import { compile_graph, validate_graph_object } from "./render/graphs.ts";
import { place_heatmap } from "./render/heatmap_placement.ts";
import { heatmap_cell_size, heatmap_data_size } from "./render/heatmap_sizes.ts";
import { render_figure, render_graph, save_graph, show_graph_object } from "./render/rendering.ts";
import { add_hovers } from "./sources.ts";

export {
    type AddHoversOptions,
    type CellSizeOptions,
    type CompileOptions,
    type DataSizeOptions,
    type DrawingSaveOptions,
    type FigureRenderOptions,
    type RenderOptions,
    type SaveOptions,
} from "./graph_operations.ts";
export { announce_draw, beat, count_work } from "./heartbeats.ts";
export { sum_float32 } from "./numerics.ts";
export { fetched_font, figure_fonts, FontLoadError, load_fonts, used_fonts } from "./render/bundled_fonts.ts";
export {
    categorical_palette,
    type ContinuousColors,
    is_specified_field,
    type PathOptions,
    type PlotlyFigure,
    type PlotlyObject,
} from "./render/common.ts";
export { svg_to_pdf, svg_to_png, svg_with_fonts } from "./render/drawings.ts";
export { type DrawnGraph, is_relevant_field } from "./render/graphs.ts";
export { place_heatmap } from "./render/heatmap_placement.ts";
export {
    log_hover_format,
    type LogHoverFormatOptions,
    number_format,
    number_text,
    type NumberTextOptions,
    percent_format,
    percent_text,
    scientific_format,
    scientific_text,
    type ScientificTextOptions,
} from "./render/number_texts.ts";
export { base64, base64_bytes, page_message, page_message_wire } from "./render/pages.ts";
export {
    type PlotlyToolbarIcon,
    type PlotlyToolbarOptions,
    show_plotly_toolbar,
    type ShownGraphButton,
    type ShownPlotlyToolbar,
} from "./render/plotly_toolbar.ts";
export {
    Drawing,
    type DrawingOptions,
    figure_graph_kind,
    GraphFigure,
    type GraphFigureOptions,
    type GraphKind,
} from "./render/results.ts";
export { type FigureDefaultsOptions, set_figure_defaults } from "./render/saves.ts";
export { type PlotlyLibrary, show_error, type ShownGraph, type ShowOptions } from "./render/show_graph.ts";
export { show_page } from "./render/show_page.ts";
export { type ShownDrawing } from "./render/shown_drawings.ts";
export { set_text_measurer, type TextMeasurer } from "./render/text_widths.ts";
export * from "./schema/constants.ts";
export * from "./schema/types.ts";
export {
    type IntegerArray,
    InvalidGraphError,
    Matrix,
    type MatrixLayout,
    type MatrixOptions,
    type MatrixValues,
    type NumberArray,
    type NumbersInput,
    type Where,
} from "./schema_support.ts";
export {
    type AnyContainer,
    type AnyLeaf,
    type AnySink,
    type ConfigurationContainer,
    type ConfigurationLeaf,
    type ConfigurationSink,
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
    type DataContainer,
    type DataLeaf,
    type DataOptions,
    type DataSink,
    get_matrix_names_data,
    get_vector_names_data,
    type MatrixDataLeaf,
    type MatrixDataSinks,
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
    type Sinks,
    type VectorDataLeaf,
    type VectorDataOptions,
    type VectorDataSinks,
    visit_configuration_sinks,
    visit_data_sinks,
    visit_graph_parts,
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
    type HeatmapSide,
    type IndexOptions,
    type MatrixConfigurationFields,
    type MatrixDataFields,
    type MatrixFields,
    type PartFields,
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
export const VERSION = "0.1.0-dev";

// The graph objects call the graph operations through the graph operations module.
set_graph_operations({
    validate: validate_graph_object,
    compile: compile_graph,
    render: render_graph,
    show: show_graph_object,
    save: save_graph,
    render_figure,
    place_heatmap,
    heatmap_data_size,
    heatmap_cell_size,
    add_hovers,
});
