// The filler of the templates of file names and titles. Every language's wrapper fills templates the same way, and
// passes the fixture set `scripts/test/template_filler/` (see "Templates of names and titles" in the usage page).

/**
 * What a filled template is for. Each part has a template for each, and each list of names has a form for each.
 *
 * - `FileNamePurpose` fills the file name of a graph.
 * - `TitlePurpose` fills a title of a graph.
 * - `DescriptionPurpose` fills the description of a graph.
 */
export type TemplatePurpose = "FileNamePurpose" | "TitlePurpose" | "DescriptionPurpose";

// The name of each purpose, as the form of a placeholder writes it.
const PURPOSE_NAMES: Readonly<Record<TemplatePurpose, string>> = {
    FileNamePurpose: "file_name",
    TitlePurpose: "title",
    DescriptionPurpose: "description",
};

/** A list of names, such as the types of the shown entries. Up to 2 are named, and more are counted. */
export interface TemplateNames {
    /** The names, in their order. */
    readonly names: readonly string[];
    /** The word which counts more than 2 names, such as `types` in `3 types`. */
    readonly counted: string;
}

/** A part with its own templates, such as a gene selection or an entry filter. */
export interface TemplatePart {
    /** The template of each purpose. */
    readonly templates: Readonly<Record<TemplatePurpose, string>>;
    /** The values of the parameters of the templates. */
    readonly parameters: TemplateParameters;
}

/**
 * The value of a template parameter: a string, a number, a list of names, a part, or a list of parts. A number is
 * written in its shortest form which reads back the same, as `String` writes it (`100`, `1.5`, `1e+21`). A list of
 * parts is joined by `_` in a file name, and by a space otherwise.
 */
export type TemplateValue = string | number | TemplateNames | TemplatePart | readonly TemplatePart[];

/** The values of the parameters of a template, by name. */
export type TemplateParameters = Readonly<Record<string, TemplateValue>>;

/**
 * The error of a template which can't be filled. Its message says what is wrong, quoting the template.
 */
export class TemplateError extends Error {
    /**
     * Construct the error of a problem.
     *
     * @param template The template.
     * @param message What is wrong.
     */
    constructor(template: string, message: string) {
        super(`${message} in the template: ${JSON.stringify(template)}`);
        this.name = "TemplateError";
    }
}

/** The options of {@link fill_template}. */
export interface FillTemplateOptions {
    /** The values of the parameters. */
    readonly parameters: TemplateParameters;
    /** What the text is for. */
    readonly purpose: TemplatePurpose;
    /** The axis of the entries of the graph, for a file name only. The default is none. */
    readonly axis?: string | null;
}

/**
 * Fill a template with the values of its parameters, for a purpose.
 *
 * - `{name}` puts in the value of the parameter `name`. Other text stays as it is.
 * - A list of names is named if it has up to 2, and counted otherwise. Its form follows the `purpose`: a file name gets
 *   `of_A_B` or `of_3_types`, a title `A, B` or `3 types`, and a description `of types A, B` or `of 3 types`.
 *   `{name:file_name}`, `{name:title}` or `{name:description}` picks the form of a list of names instead.
 * - A part is filled by its own template of the `purpose`, with its own parameters.
 * - An optional section `[...]` drops out if a list inside it is empty.
 * - A file name is made safe: each character (a Unicode code point) other than an ASCII letter, a digit, `_`, `.` or
 *   `-` becomes `_`. If an `axis` is given, `.<axis>s` is added first, as in `.metacells`.
 *
 * @param template The template, such as `{x_gene}_vs_{y_gene}`.
 * @param options The options: the values of the parameters, what the text is for, and the axis of a file name.
 * @returns The filled text.
 * @throws {TemplateError} If the template's syntax is wrong, or it names a parameter which isn't given.
 */
export function fill_template(template: string, options: FillTemplateOptions): string {
    const { parameters, purpose } = options;
    const axis = options.axis ?? null;
    if (axis !== null && purpose !== "FileNamePurpose") {
        throw new TemplateError(template, `an axis for a ${PURPOSE_NAMES[purpose]}`);
    }
    const text = filled_text(template, parameters, purpose);
    if (purpose !== "FileNamePurpose") {
        return text;
    }
    return (axis === null ? text : `${text}.${axis}s`).replace(/[^A-Za-z0-9_.-]/gu, "_");
}

// A parameter's name.
const PARAMETER_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

// The `template` filled with the `parameters` for the `purpose`, before it is made a safe file name.
function filled_text(template: string, parameters: TemplateParameters, purpose: TemplatePurpose): string {
    let text = "";
    let section: { text: string; is_empty: boolean } | null = null;
    let index = 0;
    while (index < template.length) {
        const character = template.charAt(index);
        switch (character) {
            case "{": {
                const end = template.indexOf("}", index);
                if (end < 0) {
                    throw new TemplateError(template, "an unclosed {");
                }
                const placeholder = template.slice(index + 1, end);
                const [value_text, is_empty_list] = placeholder_text(template, placeholder, parameters, purpose);
                if (section === null) {
                    text += value_text;
                } else {
                    section.text += value_text;
                    section.is_empty ||= is_empty_list;
                }
                index = end + 1;
                continue;
            }
            case "[":
                if (section !== null) {
                    throw new TemplateError(template, "a [ inside a [...] section");
                }
                section = { text: "", is_empty: false };
                break;
            case "]":
                if (section === null) {
                    throw new TemplateError(template, "a ] without a [");
                }
                if (!section.is_empty) {
                    text += section.text;
                }
                section = null;
                break;
            case "}":
                throw new TemplateError(template, "a } without a {");
            default:
                if (section === null) {
                    text += character;
                } else {
                    section.text += character;
                }
        }
        index += 1;
    }
    if (section !== null) {
        throw new TemplateError(template, "an unclosed [");
    }
    return text;
}

// The text of a `placeholder` (the text between `{` and `}`), and whether its value is an empty list.
function placeholder_text(
    template: string,
    placeholder: string,
    parameters: TemplateParameters,
    purpose: TemplatePurpose,
): [string, boolean] {
    const [name, form, ...rest] = placeholder.split(":");
    if (name === undefined || !PARAMETER_NAME.test(name) || rest.length > 0) {
        throw new TemplateError(template, `a wrong placeholder {${placeholder}}`);
    }
    if (!Object.hasOwn(parameters, name)) {
        throw new TemplateError(template, `the missing parameter ${name}`);
    }
    const value = parameters[name] as TemplateValue;
    if (form !== undefined && !is_names(value)) {
        throw new TemplateError(template, `a form of the parameter ${name}, which isn't a list of names`);
    }
    if (typeof value === "string") {
        return [value, false];
    }
    if (typeof value === "number") {
        if (!Number.isFinite(value)) {
            throw new TemplateError(template, `the value ${String(value)} of the parameter ${name}`);
        }
        return [String(value), false];
    }
    if (is_parts(value)) {
        const separator = purpose === "FileNamePurpose" ? "_" : " ";
        const texts = value.map((part) => filled_text(part.templates[purpose], part.parameters, purpose));
        return [texts.join(separator), value.length === 0];
    }
    if (is_names(value)) {
        return [names_text(value, form === undefined ? purpose : form_of(template, form)), value.names.length === 0];
    }
    return [filled_text(value.templates[purpose], value.parameters, purpose), false];
}

// The purpose named by the `form` of a placeholder.
function form_of(template: string, form: string): TemplatePurpose {
    switch (form) {
        case "file_name":
            return "FileNamePurpose";
        case "title":
            return "TitlePurpose";
        case "description":
            return "DescriptionPurpose";
        default:
            throw new TemplateError(template, `the unknown form ${form}`);
    }
}

// Whether the `value` is a list of parts.
function is_parts(value: TemplateValue): value is readonly TemplatePart[] {
    return Array.isArray(value);
}

// Whether the `value` is a list of names.
function is_names(value: TemplateValue): value is TemplateNames {
    return typeof value === "object" && !is_parts(value) && "names" in value;
}

// The text of a list of names in a `form`: up to 2 are named, and more are counted.
function names_text(names: TemplateNames, form: TemplatePurpose): string {
    const is_named = names.names.length <= 2;
    const count = String(names.names.length);
    switch (form) {
        case "FileNamePurpose":
            return is_named ? `of_${names.names.join("_")}` : `of_${count}_${names.counted}`;
        case "TitlePurpose":
            return is_named ? names.names.join(", ") : `${count} ${names.counted}`;
        case "DescriptionPurpose":
            return is_named ? `of ${names.counted} ${names.names.join(", ")}` : `of ${count} ${names.counted}`;
    }
}
