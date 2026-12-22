// The cases of the template filler's fixture, whose files `make template_filler_fixture` writes in
// scripts/test/template_filler. Every language's template filler passes them (see "Templates of names and titles" in
// ts/usage.md). The parts and the expected texts are those of today's metacellswidgets.

import type { TemplateNames, TemplateParameters, TemplatePart, TemplatePurpose } from "../src/template_filler.ts";
import { fixture_directory, type FixtureFile } from "./fixture_files.ts";

/** The directory of the files of the template filler's fixture. */
export const TEMPLATE_FILLER_FIXTURE = fixture_directory("template_filler");

/** What a case gives the template filler. */
export interface TemplateFillerInputs {
    /** The template. */
    template: string;
    /** The values of its parameters. */
    parameters: TemplateParameters;
    /** What the text is for. */
    purpose: TemplatePurpose;
    /** The axis of the entries, for a file name, or `null` for none. */
    axis: string | null;
}

/**
 * A case of the template filler: its name, its inputs, and the text it fills or the message of the TS error which
 * refuses it. The fixture holds a refusal as `"error": "invalid"`, since the message is each language's own.
 */
export type TemplateFillerCase = {
    /** The name of the case, which is the name of its file. */
    name: string;
    /** What it gives the template filler. */
    inputs: TemplateFillerInputs;
} & (
    | {
          /** The filled text. */
          expected: string;
      }
    | {
          /** The message of the TS error. */
          error: string;
      }
);

const E_ACUTE = String.fromCodePoint(0xe9);
const GRINNING_FACE = String.fromCodePoint(0x1f600);

// A list of names counted by the word `counted`.
function names(listed: string[], counted: string): TemplateNames {
    return { names: listed, counted };
}

// The strongest `count` marker genes (`TopMarkers`).
function top_markers(count: number): TemplatePart {
    const text = "top {count} markers";
    return {
        templates: { FileNamePurpose: "top_{count}_markers", TitlePurpose: text, DescriptionPurpose: text },
        parameters: { count },
    };
}

// The genes with the `listed` names (`GeneList`).
function listed_genes(listed: string[]): TemplatePart {
    return {
        templates: { FileNamePurpose: "listed_genes", TitlePurpose: "{names}", DescriptionPurpose: "{names:title}" },
        parameters: { names: names(listed, "genes") },
    };
}

// The entries of the `types` (`OfTypes`).
function of_types(types: string[]): TemplatePart {
    return {
        templates: { FileNamePurpose: "{types}", TitlePurpose: "{types}", DescriptionPurpose: "{types}" },
        parameters: { types: names(types, "types") },
    };
}

// The entries in the neighborhood of the `block` (`InNeighborhood`).
function in_neighborhood(block: string): TemplatePart {
    return {
        templates: {
            FileNamePurpose: "in_neighborhood_{block}",
            TitlePurpose: "neighborhood of {block}",
            DescriptionPurpose: "in the neighborhood of {block}",
        },
        parameters: { block },
    };
}

// The entries with the `listed` names (`EntryList`).
function entry_list(listed: string[]): TemplatePart {
    return {
        templates: { FileNamePurpose: "{names}", TitlePurpose: "{names}", DescriptionPurpose: "{names:title}" },
        parameters: { names: names(listed, "entries") },
    };
}

// The templates of the genes heatmap's file name and description.
const HEATMAP_FILE_NAME = "{genes}_heatmap[_{entries}]";
const HEATMAP_DESCRIPTION = "{genes}[ in {axis}s {entries}]";

/**
 * The cases of the template filler's fixture. Together, they cover each rule of filling a template.
 *
 * @returns The cases.
 */
export function template_filler_cases(): TemplateFillerCase[] {
    return [
        {
            name: "gene_gene.file_name",
            inputs: {
                template: "{x_gene}_vs_{y_gene}",
                parameters: { x_gene: "Foxa2", y_gene: "Eomes" },
                purpose: "FileNamePurpose",
                axis: "metacell",
            },
            expected: "Foxa2_vs_Eomes.metacells",
        },
        {
            name: "gene_gene.file_name.safe",
            inputs: {
                template: "{x_gene}_vs_{y_gene}",
                parameters: { x_gene: "H2-K1/b", y_gene: `Gene ${E_ACUTE}${GRINNING_FACE}` },
                purpose: "FileNamePurpose",
                axis: "block",
            },
            expected: "H2-K1_b_vs_Gene___.blocks",
        },
        {
            name: "gene_gene.file_name.no_axis",
            inputs: {
                template: "{x_gene}_vs_{y_gene}",
                parameters: { x_gene: "Foxa2", y_gene: "Eomes" },
                purpose: "FileNamePurpose",
                axis: null,
            },
            expected: "Foxa2_vs_Eomes",
        },
        {
            name: "gene_gene.title",
            inputs: {
                template: "{x_gene} vs. {y_gene}",
                parameters: { x_gene: "H2-K1/b", y_gene: `Gene ${E_ACUTE}${GRINNING_FACE}` },
                purpose: "TitlePurpose",
                axis: null,
            },
            expected: `H2-K1/b vs. Gene ${E_ACUTE}${GRINNING_FACE}`,
        },
        {
            name: "heatmap.file_name",
            inputs: {
                template: HEATMAP_FILE_NAME,
                parameters: { genes: top_markers(100), entries: [in_neighborhood("B12")] },
                purpose: "FileNamePurpose",
                axis: "block",
            },
            expected: "top_100_markers_heatmap_in_neighborhood_B12.blocks",
        },
        {
            name: "heatmap.file_name.entries",
            inputs: {
                template: HEATMAP_FILE_NAME,
                parameters: {
                    genes: top_markers(100),
                    entries: [of_types(["T1", "T2", "T3"]), in_neighborhood("B12")],
                },
                purpose: "FileNamePurpose",
                axis: "metacell",
            },
            expected: "top_100_markers_heatmap_of_3_types_in_neighborhood_B12.metacells",
        },
        {
            name: "heatmap.file_name.no_entries",
            inputs: {
                template: HEATMAP_FILE_NAME,
                parameters: { genes: listed_genes(["Foxa2", "Eomes"]), entries: [] },
                purpose: "FileNamePurpose",
                axis: "metacell",
            },
            expected: "listed_genes_heatmap.metacells",
        },
        {
            name: "heatmap.description",
            inputs: {
                template: HEATMAP_DESCRIPTION,
                parameters: {
                    genes: top_markers(100),
                    axis: "metacell",
                    entries: [of_types(["T1", "T2"]), in_neighborhood("B12")],
                },
                purpose: "DescriptionPurpose",
                axis: null,
            },
            expected: "top 100 markers in metacells of types T1, T2 in the neighborhood of B12",
        },
        {
            name: "heatmap.description.no_entries",
            inputs: {
                template: HEATMAP_DESCRIPTION,
                parameters: { genes: top_markers(100), axis: "metacell", entries: [] },
                purpose: "DescriptionPurpose",
                axis: null,
            },
            expected: "top 100 markers",
        },
        {
            name: "heatmap.description.listed_genes",
            inputs: {
                template: HEATMAP_DESCRIPTION,
                parameters: { genes: listed_genes(["Foxa2", "Eomes"]), axis: "block", entries: [entry_list(["B1"])] },
                purpose: "DescriptionPurpose",
                axis: null,
            },
            expected: "Foxa2, Eomes in blocks B1",
        },
        {
            name: "heatmap.description.counted",
            inputs: {
                template: HEATMAP_DESCRIPTION,
                parameters: {
                    genes: listed_genes(["Foxa2", "Eomes", "Sox17"]),
                    axis: "metacell",
                    entries: [of_types(["T1", "T2", "T3"]), entry_list(["M1", "M2", "M3", "M4"])],
                },
                purpose: "DescriptionPurpose",
                axis: null,
            },
            expected: "3 genes in metacells of 3 types 4 entries",
        },
        {
            name: "differential_expression.file_name",
            inputs: {
                template: "{x_entries}_vs_{y_entries}.differential_expression",
                parameters: { x_entries: [of_types(["Endoderm"])], y_entries: [of_types(["Mesoderm", "Ectoderm"])] },
                purpose: "FileNamePurpose",
                axis: "metacell",
            },
            expected: "of_Endoderm_vs_of_Mesoderm_Ectoderm.differential_expression.metacells",
        },
        {
            name: "differential_expression.file_name.no_entries",
            inputs: {
                template: "{x_entries}_vs_{y_entries}.differential_expression",
                parameters: { x_entries: [], y_entries: [entry_list(["M1", "M2", "M3"])] },
                purpose: "FileNamePurpose",
                axis: "metacell",
            },
            expected: "_vs_of_3_entries.differential_expression.metacells",
        },
        {
            name: "types.title",
            inputs: {
                template: "{types} / {more}",
                parameters: { types: names(["A", "B"], "types"), more: names(["A", "B", "C"], "types") },
                purpose: "TitlePurpose",
                axis: null,
            },
            expected: "A, B / 3 types",
        },
        {
            name: "types.forms",
            inputs: {
                template: "{types:file_name} {types:title} {types:description} {types}",
                parameters: { types: names(["A"], "types") },
                purpose: "TitlePurpose",
                axis: null,
            },
            expected: "of_A A of types A A",
        },
        {
            name: "sections",
            inputs: {
                template: "a[b]c[ {none}][ {some}]",
                parameters: { none: names([], "types"), some: names(["A"], "types") },
                purpose: "TitlePurpose",
                axis: null,
            },
            expected: "abc A",
        },
        {
            name: "numbers",
            inputs: {
                template: "{count} {fold} {big} {small}",
                parameters: { count: 100, fold: 1.5, big: 1e21, small: 0.1 + 0.2 },
                purpose: "TitlePurpose",
                axis: null,
            },
            expected: "100 1.5 1e+21 0.30000000000000004",
        },
        ...refusal_cases(),
    ];
}

/**
 * The content of the file of a case.
 *
 * @param filler_case The case.
 * @returns Its inputs, and its expected text or `error: "invalid"`.
 */
export function template_filler_file(filler_case: TemplateFillerCase): FixtureFile<TemplateFillerInputs, string> {
    if ("expected" in filler_case) {
        return { inputs: filler_case.inputs, expected: filler_case.expected };
    }
    return { inputs: filler_case.inputs, error: "invalid" };
}

// The parameters of the refused cases.
const REFUSED_PARAMETERS: TemplateParameters = {
    gene: "Foxa2",
    types: names(["A"], "types"),
    count: 3,
    part: top_markers(100),
};

// The cases which the template filler refuses: each case's name, its template, and the message of the TS error.
function refusal_cases(): TemplateFillerCase[] {
    const refusals: [string, string, string][] = [
        ["unclosed_brace", "{gene", "an unclosed {"],
        ["stray_brace", "gene}", "a } without a {"],
        ["unclosed_bracket", "[gene", "an unclosed ["],
        ["stray_bracket", "gene]", "a ] without a ["],
        ["nested_section", "[[{types}]]", "a [ inside a [...] section"],
        ["empty_placeholder", "{}", "a wrong placeholder {}"],
        ["wrong_name", "{1gene}", "a wrong placeholder {1gene}"],
        ["two_forms", "{types:title:title}", "a wrong placeholder {types:title:title}"],
        ["missing_parameter", "{name}", "the missing parameter name"],
        ["inherited_name", "{toString}", "the missing parameter toString"],
        ["unknown_form", "{types:plural}", "the unknown form plural"],
        ["form_of_string", "{gene:title}", "a form of the parameter gene, which isn't a list of names"],
        ["form_of_number", "{count:title}", "a form of the parameter count, which isn't a list of names"],
        ["form_of_part", "{part:title}", "a form of the parameter part, which isn't a list of names"],
    ];
    const cases: TemplateFillerCase[] = refusals.map(([name, template, message]) => ({
        name: `refuses.${name}`,
        inputs: { template, parameters: REFUSED_PARAMETERS, purpose: "TitlePurpose", axis: null },
        error: `${message} in the template: ${JSON.stringify(template)}`,
    }));
    cases.push({
        name: "refuses.axis_of_title",
        inputs: { template: "{gene}", parameters: REFUSED_PARAMETERS, purpose: "TitlePurpose", axis: "metacell" },
        error: 'an axis for a title in the template: "{gene}"',
    });
    return cases;
}
