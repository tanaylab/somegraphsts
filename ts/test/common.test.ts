import "./plotly_globals.ts";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, it } from "node:test";

import plotly_color from "plotly.js/src/components/color/index.js";

import { load_schema, type SchemaFile } from "../../scripts/generator/load_schema.ts";
import { struct_named } from "../../scripts/generator/order.ts";
import {
    atand,
    categorical_colors_dict,
    categorical_palette,
    type ContinuousColors,
    cosd,
    drawn_palette,
    ensure_cached_scale,
    face_name,
    float32_text,
    hover_lines_text,
    hovered_point_index,
    irrelevant_axis_field_reason,
    is_default_scale,
    is_specified_field,
    parts_hover,
    round_to_even,
    sind,
    validate_axis_configuration,
    validate_axis_fields,
    validate_bands_configuration,
    validate_colors_configuration,
    validate_entities_order,
    validate_figure_configuration,
    validate_hover_formats,
    validate_hover_lines_length,
    validate_hover_lines_size,
    validate_legend_configuration,
    validate_line_configuration,
    validate_named_palette,
    validate_scale_configuration,
    validate_sizes_configuration,
    validate_some_are_shown,
} from "../src/render/common.ts";
import { is_color } from "../src/render/validations.ts";
import { EMPTY_CATEGORY_COLOR, NAMED_COLOR_SCALES } from "../src/schema/constants.ts";
import { AXIS_FACTS, AXIS_FIELD_HIDERS } from "../src/schema/internal_constants.ts";
import {
    AutomaticColors,
    AxisConfiguration,
    BandsConfiguration,
    BarsGraphConfiguration,
    BundledFont,
    CategoricalPalette,
    ColorsConfiguration,
    type ColorsConfigurationOptions,
    ComputedCategoricalPalette,
    type ComputedCategoricalPaletteOptions,
    ContinuousPalette,
    FigureConfiguration,
    from_wire,
    LegendConfiguration,
    LineConfiguration,
    LogFormat,
    MatrixHoverTexts,
    MatrixHoverValues,
    NamedPalette,
    NumberFormat,
    PercentFormat,
    PointsGraphConfiguration,
    ScaleConfiguration,
    ScientificFormat,
    SizesConfiguration,
    to_wire,
    VectorEntitiesData,
    type VectorHoverLine,
    VectorHoverTexts,
    VectorHoverValues,
} from "../src/schema/types.ts";
import { InvalidGraphError, type Where } from "../src/schema_support.ts";

// Where the configurations of the tests are, and its path.
const WHERE: Where = ["configuration", "part"];
const PART = "graph.configuration.part";

// The model of the schema files.
const MODEL = load_schema(schema_file("somegraphs.schema.json"), schema_file("somegraphs.outputs.schema.json"));

// A schema file, by its name.
function schema_file(name: string): SchemaFile {
    const path = join(import.meta.dirname, "..", "..", "schema", name);
    return { name, schema: JSON.parse(readFileSync(path, "utf8")) };
}

// The paths of the leaf fields of a struct of the schema, by its name, in their order in the schema. The fields of a
// field of a struct type are leaves under its path.
function leaf_field_paths(name: string): string[] {
    return struct_named(MODEL, name).fields.flatMap((field) =>
        field.type.kind === "struct"
            ? leaf_field_paths(field.type.name).map((path) => `${field.name}.${path}`)
            : [field.name],
    );
}

// Check that a validation throws an `InvalidGraphError` at a path (under the part), of a message.
function assert_invalid(validation: () => void, path: string, message: string): void {
    assert.throws(validation, (error: unknown) => {
        assert.ok(error instanceof InvalidGraphError);
        assert.equal(error.path, `${PART}${path}`);
        assert.equal(error.message, message);
        return true;
    });
}

describe("the named color scales", () => {
    it("go from 0 to 1 through valid colors", () => {
        assert.equal(NAMED_COLOR_SCALES.size, 27);
        for (const [name, scale] of NAMED_COLOR_SCALES) {
            assert.equal(scale[0]?.[0], 0, name);
            assert.equal(scale.at(-1)?.[0], 1, name);
            scale.forEach(([value, color], index) => {
                assert.ok(index === 0 || value >= (scale[index - 1]?.[0] ?? Infinity), name);
                assert.ok(is_color(color), `${name}: ${color}`);
            });
        }
    });

    it("have the stops of plotly.js's scales of the same names", () => {
        const { scales } = createRequire(import.meta.url)("plotly.js/src/components/colorscale/scales.js") as {
            readonly scales: Readonly<Record<string, readonly (readonly [number, string])[]>>;
        };
        // plotly.js rounds the stops of some scales (e.g. Cividis' 1/17 as 0.058824), where ours are exact.
        const channels = (scale: readonly (readonly [number, string])[]): unknown[] =>
            scale.map(([value, color]) => [Math.round(value * 1e6) / 1e6, plotly_color.parse(color)]);
        const shared_names = Object.keys(scales).filter((name) => NAMED_COLOR_SCALES.has(name));
        assert.ok(shared_names.length >= 18, shared_names.join(", "));
        for (const name of shared_names) {
            const scale = NAMED_COLOR_SCALES.get(name) as readonly (readonly [number, string])[];
            assert.deepEqual(channels(scale), channels(scales[name] ?? []), name);
        }
    });
});

// Check the values (within the rounding errors of SomeGraphs.jl's `Float32`s) and colors of a color scale.
function assert_same_scale(actual: ContinuousColors, expected: ContinuousColors): void {
    assert.deepEqual(
        actual.map(([, color]) => color),
        expected.map(([, color]) => color),
    );
    actual.forEach(([value], index) => {
        const expected_value = expected[index]?.[0] as number;
        assert.ok(Math.abs(value - expected_value) < 1e-7, `${String(value)} != ${String(expected_value)}`);
    });
}

describe("ensure_cached_scale", () => {
    it("is the named color scale, computed once", () => {
        assert.equal(ensure_cached_scale("Reds"), NAMED_COLOR_SCALES.get("Reds"));
        assert.equal(ensure_cached_scale("Reds_r"), ensure_cached_scale("Reds_r"));
    });

    it("reverses a scale", () => {
        assert_same_scale(ensure_cached_scale("Reds_r"), [
            [0, "rgb(178,10,28)"],
            [0.6, "rgb(245,160,105)"],
            [0.8, "rgb(245,195,157)"],
            [1, "rgb(220,220,220)"],
        ]);
    });

    it("whitens the bottom of the values", () => {
        assert_same_scale(ensure_cached_scale("Reds_z:0.2:0.4"), [
            [0, "white"],
            [0.2 - 1e-6, "white"],
            [0.2, "rgb(245,160,105)"],
            [1, "rgb(178,10,28)"],
        ]);
        assert_same_scale(ensure_cached_scale("Reds_z:0.2:0.3"), [
            [0, "white"],
            [0.2 - 1e-6, "white"],
            [0.2, "#F5B386"],
            [0.2 + (0.1 * 0.8) / 0.7, "rgb(245,160,105)"],
            [1, "rgb(178,10,28)"],
        ]);
    });

    it("whitens the middle of the values", () => {
        assert_same_scale(ensure_cached_scale("RdBu_r_c:0.2:0.4"), [
            [0, "rgb(178,10,28)"],
            [0.4, "#E6915A"],
            [0.4 + 1e-6, "white"],
            [0.6 - 1e-6, "white"],
            [0.6, "#6380EE"],
            [1, "rgb(5,10,172)"],
        ]);
        assert_same_scale(ensure_cached_scale("RdBu_r_c:0.2:0.5"), [
            [0, "rgb(178,10,28)"],
            [0.4, "#DE8553"],
            [0.4 + 1e-6, "white"],
            [0.6 - 1e-6, "white"],
            [0.6, "#5A76E5"],
            [1, "rgb(5,10,172)"],
        ]);
    });

    it("colors the top or the bottom of the values", () => {
        assert_same_scale(ensure_cached_scale("Reds_o:0.2:magenta"), [
            [0, "rgb(220,220,220)"],
            [0.16, "rgb(245,195,157)"],
            [0.32, "rgb(245,160,105)"],
            [0.8, "rgb(178,10,28)"],
            [0.8 + 1e-6, "magenta"],
            [1, "magenta"],
        ]);
        assert_same_scale(ensure_cached_scale("Reds_u:0.2:magenta"), [
            [0, "magenta"],
            [0.2 - 1e-6, "magenta"],
            [0.2, "rgb(220,220,220)"],
            [0.36, "rgb(245,195,157)"],
            [0.52, "rgb(245,160,105)"],
            [1, "rgb(178,10,28)"],
        ]);
    });

    it("fails on an invalid name", () => {
        for (const name of ["Oobleck", "Reds_x"]) {
            assert.throws(
                () => ensure_cached_scale(name),
                new Error(`internal error: an invalid named palette: ${name}`),
            );
        }
    });
});

describe("categorical_palette", () => {
    // The colors of the categorical palette of some values, as it is drawn.
    function drawn_colors(
        values: string[],
        options: Omit<ComputedCategoricalPaletteOptions, "categories"> = {},
    ): [string, string][] {
        const palette = drawn_palette(categorical_palette(values, options)) as CategoricalPalette;
        return [...categorical_colors_dict(palette)];
    }

    it("gives a computed categorical palette of the values, of HSV and a grey empty color by default", () => {
        const palette = categorical_palette(["c", "b", "c"]);
        assert.ok(palette instanceof ComputedCategoricalPalette);
        assert.deepEqual(palette.categories, ["c", "b", "c"]);
        assert.deepEqual(palette.palette, new NamedPalette({ name: "HSV" }));
        assert.equal(palette.empty_color, EMPTY_CATEGORY_COLOR);
        assert.deepEqual(
            categorical_palette(["a"], { palette: "Reds_r" }).palette,
            new NamedPalette({ name: "Reds_r" }),
        );
        assert.deepEqual(
            categorical_palette(["a"], {
                palette: [
                    [0, "red"],
                    [10, "blue"],
                ],
            }).palette,
            new ContinuousPalette({ values: [0, 10], colors: ["red", "blue"] }),
        );
    });

    it("is drawn by coloring the sorted values from the HSV color scale", () => {
        assert.deepEqual(drawn_colors(["c", "b", "a", "a", "d"]), [
            ["a", "#9AFF00"],
            ["b", "#00DFD6"],
            ["c", "#8404FF"],
            ["d", "#ff0000"],
        ]);
        assert.deepEqual(drawn_colors(["b", "a"]), [
            ["a", "#00DFD6"],
            ["b", "#ff0000"],
        ]);
        const sixteen = drawn_colors(Array.from({ length: 16 }, (_, index) => String.fromCharCode(97 + index)));
        assert.equal(new Set(sixteen.map(([, color]) => color)).size, 16);
        assert.deepEqual(sixteen[15], ["p", "#ff0000"]);
    });

    it("is drawn with the values sorted by their UTF-16 code units", () => {
        // By code points, U+FFFF is before U+1F600, but its UTF-16 code unit is after U+1F600's first one (0xD83D).
        assert.deepEqual(
            drawn_colors(["\uFFFF", "\u{1F600}"]).map(([value]) => value),
            ["\u{1F600}", "\uFFFF"],
        );
    });

    it("is drawn with the empty value colored by its own color, which takes none of the scale's colors", () => {
        const colors = drawn_colors(["b", "a"]);
        assert.deepEqual(drawn_colors(["b", "", "a", ""]), [...colors, ["", EMPTY_CATEGORY_COLOR]]);
        assert.deepEqual(drawn_colors(["b", "", "a"], { empty_color: "black" }), [...colors, ["", "black"]]);
        assert.deepEqual(drawn_colors([""]), [["", EMPTY_CATEGORY_COLOR]]);
        assert.deepEqual(drawn_colors(["b", "a"], { empty_color: null }), colors);
    });

    it("is drawn from another named palette, with each suffix", () => {
        assert.deepEqual(drawn_colors(["c", "b", "a", "d"], { palette: "HSV_r" }), [
            ["a", "#8404FF"],
            ["b", "#00DFD6"],
            ["c", "#9AFF00"],
            ["d", "#ff0000"],
        ]);
        // A user's color, of an overflow or an underflow, is given as is.
        for (const color of ["transparent", "rgba(0,0,255,0.5)"]) {
            assert.deepEqual(drawn_colors(["a", "b"], { palette: `Reds_o:0.5:${color}` }), [
                ["a", "rgb(178,10,28)"],
                ["b", color],
            ]);
            const underflow = drawn_colors(["a", "b", "c"], { palette: `Reds_u:0.5:${color}` });
            assert.deepEqual(underflow[0], ["a", color]);
            assert.deepEqual(underflow[2], ["c", "rgb(178,10,28)"]);
        }
        // A cut of a zero or a center inside the sharp step to an overflow color takes that color, so the colors above
        // the white ones are transparent.
        assert.deepEqual(drawn_colors(["a", "b"], { palette: "Reds_o:0.5:transparent_z:0.5:0.5000005" }), [
            ["a", "transparent"],
            ["b", "transparent"],
        ]);
        assert.deepEqual(drawn_colors(["a", "b"], { palette: "Reds_o:0.5:transparent_c:0.5:0.000001" }), [
            ["a", "white"],
            ["b", "transparent"],
        ]);
    });

    it("is drawn from a user's color scale, stretched to be from 0 to 1, blended in linear sRGB", () => {
        const expected = [
            ["a", "#BC00BC"],
            ["b", "blue"],
        ];
        for (const values of [
            [0, 1],
            [0, 10],
            [-3, -1],
        ]) {
            assert.deepEqual(
                drawn_colors(["a", "b"], {
                    palette: new ContinuousPalette({ values, colors: ["red", "blue"] }),
                }),
                expected,
            );
        }
        // A cut inside a user's band blends its colors, and a cut at an entry gives its color as is.
        assert.deepEqual(
            drawn_colors(["a", "b", "c", "d"], {
                palette: new ContinuousPalette({ values: [0, 1, 2], colors: ["red", "rgb(0,255,0)", "blue"] }),
            }),
            [
                ["a", "#BCBC00"],
                ["b", "rgb(0,255,0)"],
                ["c", "#00BCBC"],
                ["d", "blue"],
            ],
        );
    });

    it("is drawn as is unless it is computed", () => {
        const palette = new CategoricalPalette({ categories: ["a"], colors: ["red"] });
        assert.equal(drawn_palette(palette), palette);
        assert.equal(drawn_palette(null), null);
    });
});

describe("AutomaticColors", () => {
    // The automatic colors after a round trip through the wire, of colors configuration.
    function round_trip(palette: AutomaticColors): AutomaticColors {
        const wire = to_wire(new ColorsConfiguration({ palette }));
        return from_wire("ColorsConfiguration", wire.json, wire.buffers).palette as AutomaticColors;
    }

    it("has an empty color, grey by default, which goes through the wire", () => {
        assert.equal(new AutomaticColors().empty_color, EMPTY_CATEGORY_COLOR);
        assert.deepEqual(round_trip(new AutomaticColors()), new AutomaticColors());
        for (const empty_color of ["black", null]) {
            assert.deepEqual(round_trip(new AutomaticColors({ empty_color })), new AutomaticColors({ empty_color }));
        }
    });
});

// A valid integrity of a bundled font. The validation doesn't check it against any file.
const FONT_INTEGRITY = `sha384-${"B".repeat(64)}`;

describe("BundledFont", () => {
    // The bundled font after a round trip through the wire, of a figure configuration.
    function round_trip(font: BundledFont): BundledFont {
        const wire = to_wire(new FigureConfiguration({ fonts: [font] }));
        return from_wire("FigureConfiguration", wire.json, wire.buffers).fonts[0] as BundledFont;
    }

    it("has a face, regular by default, which goes through the wire", () => {
        const regular = new BundledFont({ family: "A", url: "https://fonts.example/a.ttf", integrity: FONT_INTEGRITY });
        assert.equal(face_name(regular), "regular");
        assert.deepEqual(round_trip(regular), regular);
        for (const [is_bold, is_italic, name] of [
            [true, false, "bold"],
            [false, true, "italic"],
            [true, true, "bold italic"],
        ] as const) {
            const font = new BundledFont({
                family: "A",
                url: "https://fonts.example/a.ttf",
                integrity: FONT_INTEGRITY,
                is_bold,
                is_italic,
            });
            assert.equal(face_name(font), name);
            assert.deepEqual(round_trip(font), font);
        }
    });
});

describe("validate_figure_configuration", () => {
    it("accepts the defaults", () => {
        validate_figure_configuration(WHERE, new FigureConfiguration());
    });

    it("requires non-negative margins", () => {
        assert_invalid(
            () => {
                validate_figure_configuration(WHERE, new FigureConfiguration({ margins: { top: -1 } }));
            },
            ".margins.top",
            `too low ${PART}.margins.top: -1\nis not at least: 0`,
        );
    });

    it("requires positive sizes", () => {
        assert_invalid(
            () => {
                validate_figure_configuration(WHERE, new FigureConfiguration({ data_size: { height: 0 } }));
            },
            ".data_size.height",
            `too low ${PART}.data_size.height: 0\nis not above: 0`,
        );
    });

    it("requires a dimension in the size or the data size, not both", () => {
        validate_figure_configuration(
            WHERE,
            new FigureConfiguration({ size: { width: 100 }, data_size: { height: 10 } }),
        );
        assert_invalid(
            () => {
                validate_figure_configuration(
                    WHERE,
                    new FigureConfiguration({ size: { width: 100 }, data_size: { width: 10 } }),
                );
            },
            ".size.width",
            `can't specify both ${PART}.size.width\nand ${PART}.data_size.width`,
        );
    });

    it("requires valid colors", () => {
        assert_invalid(
            () => {
                validate_figure_configuration(WHERE, new FigureConfiguration({ paper_color: "Oobleck" }));
            },
            ".paper_color",
            `invalid ${PART}.paper_color: Oobleck`,
        );
    });

    it("accepts a CSS font-family list", () => {
        const accented = `${String.fromCodePoint(0xe9)}t${String.fromCodePoint(0xe9)}`;
        for (const font_family of [
            "Lato",
            "sans-serif",
            "Lato, sans-serif",
            ' "Lato Bold" ,  Open   Sans,serif ',
            `'Font, with comma', -x-font, --custom, ${accented}`,
            "Arial, MONOSPACE, ui-rounded",
        ]) {
            validate_figure_configuration(WHERE, new FigureConfiguration({ font_family }));
        }
    });

    it("rejects a font family which isn't a CSS font-family list", () => {
        for (const font_family of [
            "",
            " ",
            "Lato,",
            ", Lato",
            "Lato,,serif",
            '"Lato',
            String.raw`"La\to"`,
            "12px Lato",
            "Lato Bold!",
            "inherit",
            "Lato, initial",
            "Open Default",
        ]) {
            assert_invalid(
                () => {
                    validate_figure_configuration(WHERE, new FigureConfiguration({ font_family }));
                },
                ".font_family",
                `invalid ${PART}.font_family: ${font_family}\nis not a CSS font-family list`,
            );
        }
    });

    it("accepts fonts of http: and https: URLs, with their integrity", () => {
        validate_figure_configuration(
            WHERE,
            new FigureConfiguration({
                fonts: [
                    { family: "A", url: "https://example.com/a.woff2", integrity: `sha256-${"A".repeat(43)}=` },
                    { family: "B", url: "https://example.com/b.woff2", integrity: `sha384-${"B".repeat(64)}` },
                    { family: "C", url: "https://example.com/c.woff2", integrity: `sha512-${"C".repeat(86)}==` },
                    { family: "D", url: "http://127.0.0.1:8000/d.ttf", integrity: `sha384-${"+/".repeat(32)}` },
                ],
            }),
        );
    });

    it("rejects a font without a family name", () => {
        assert_invalid(
            () => {
                validate_figure_configuration(
                    WHERE,
                    new FigureConfiguration({
                        fonts: [{ family: " ", url: "https://fonts.example/a.ttf", integrity: FONT_INTEGRITY }],
                    }),
                );
            },
            ".fonts[0].family",
            `empty ${PART}.fonts[0].family`,
        );
    });

    it("rejects a font whose URL isn't http: or https:", () => {
        for (const url of ["file:///fonts/a.ttf", "fonts/a.ttf", "data:font/ttf;base64,AAAA"]) {
            assert_invalid(
                () => {
                    validate_figure_configuration(
                        WHERE,
                        new FigureConfiguration({ fonts: [{ family: "A", url, integrity: FONT_INTEGRITY }] }),
                    );
                },
                ".fonts[0].url",
                `unsupported ${PART}.fonts[0].url: ${url}\nis not an http: or an https: URL`,
            );
        }
    });

    it("rejects a font whose integrity isn't a Subresource Integrity hash", () => {
        for (const integrity of [
            "",
            `sha384-${"B".repeat(63)}`,
            `sha256-${"A".repeat(44)}`,
            `md5-${"A".repeat(22)}==`,
            `sha384-${"B".repeat(64)} sha384-${"B".repeat(64)}`,
            `sha512-${"C".repeat(86)}=`,
        ]) {
            assert_invalid(
                () => {
                    validate_figure_configuration(
                        WHERE,
                        new FigureConfiguration({
                            fonts: [{ family: "A", url: "https://fonts.example/a.ttf", integrity }],
                        }),
                    );
                },
                ".fonts[0].integrity",
                `invalid ${PART}.fonts[0].integrity: ${integrity}\n` +
                    "is not a sha256, sha384 or sha512 Subresource Integrity hash",
            );
        }
    });

    it("accepts the faces of a family, each from its own URL, and the same font twice", () => {
        validate_figure_configuration(
            WHERE,
            new FigureConfiguration({
                fonts: [
                    { family: "A", url: "https://fonts.example/a.ttf" },
                    { family: "A", url: "https://fonts.example/a_bold.ttf", is_bold: true },
                    { family: "A", url: "https://fonts.example/a_italic.ttf", is_italic: true },
                    { family: "A", url: "https://fonts.example/a_bold_italic.ttf", is_bold: true, is_italic: true },
                    { family: "B", url: "https://fonts.example/b.ttf" },
                    { family: "A", url: "https://fonts.example/a.ttf" },
                ].map((font) => ({ ...font, integrity: FONT_INTEGRITY })),
            }),
        );
    });

    it("rejects a face of a family (ignoring the case of its name) from two URLs", () => {
        assert_invalid(
            () => {
                validate_figure_configuration(
                    WHERE,
                    new FigureConfiguration({
                        fonts: [
                            { family: "Lato", url: "https://fonts.example/lato_bold.ttf", is_bold: true },
                            { family: "Lato", url: "https://fonts.example/lato.ttf" },
                            { family: "Lato", url: "https://fonts.example/lato_bold.ttf", is_bold: true },
                            { family: "LATO", url: "https://fonts.example/other_bold.ttf", is_bold: true },
                        ].map((font) => ({ ...font, integrity: FONT_INTEGRITY })),
                    }),
                );
            },
            ".fonts[3].url",
            `can't specify both ${PART}.fonts[0].url: https://fonts.example/lato_bold.ttf\n` +
                `and ${PART}.fonts[3].url: https://fonts.example/other_bold.ttf\n` +
                "for the bold face of the font family: LATO",
        );
    });
});

describe("validate_scale_configuration", () => {
    it("accepts a log scale whose limits have a log", () => {
        validate_scale_configuration(
            WHERE,
            new ScaleConfiguration({ log_base: "Log10Base", log_regularization: 1, minimum: -0.5, maximum: 10 }),
        );
    });

    it("requires finite limits", () => {
        assert_invalid(
            () => {
                validate_scale_configuration(WHERE, new ScaleConfiguration({ maximum: Infinity }));
            },
            ".maximum",
            `non-finite ${PART}.maximum: Inf`,
        );
    });

    it("requires a non-empty range", () => {
        assert_invalid(
            () => {
                validate_scale_configuration(WHERE, new ScaleConfiguration({ minimum: 2, maximum: 1 }));
            },
            ".minimum",
            `range low limit ${PART}.minimum: 2.0\nis not below high limit ${PART}.maximum: 1.0`,
        );
    });

    it("requires a log base for a log regularization", () => {
        assert_invalid(
            () => {
                validate_scale_configuration(WHERE, new ScaleConfiguration({ log_regularization: 1 }));
            },
            ".log_regularization",
            `non-zero non-log ${PART}.log_regularization: 1.0`,
        );
    });

    it("requires a non-negative log regularization", () => {
        assert_invalid(
            () => {
                validate_scale_configuration(
                    WHERE,
                    new ScaleConfiguration({ log_base: "Log2Base", log_regularization: -1 }),
                );
            },
            ".log_regularization",
            `too low ${PART}.log_regularization: -1.0\nis not at least: 0`,
        );
    });

    it("requires limits which have a log", () => {
        assert_invalid(
            () => {
                validate_scale_configuration(WHERE, new ScaleConfiguration({ log_base: "Log2Base", maximum: 0 }));
            },
            ".maximum",
            `too low (${PART}.maximum + ${PART}.log_regularization): 0.0\nis not above: 0`,
        );
    });

    it("requires non-negative ticks digits", () => {
        assert_invalid(
            () => {
                validate_scale_configuration(WHERE, new ScaleConfiguration({ ticks_digits: -1 }));
            },
            ".ticks_digits",
            `too low ${PART}.ticks_digits: -1\nis not at least: 0`,
        );
    });

    it("knows the default scale", () => {
        assert.ok(is_default_scale(new ScaleConfiguration({ ticks_digits: 2 })));
        assert.ok(!is_default_scale(new ScaleConfiguration({ include_hidden: false })));
    });
});

describe("validate_axis_configuration", () => {
    it("accepts a value position with its value", () => {
        validate_axis_configuration(
            WHERE,
            new AxisConfiguration({ position: "ValuePosition", position_value: 1, ticks_angle: -90 }),
        );
    });

    it("requires the value of a value position", () => {
        assert_invalid(
            () => {
                validate_axis_configuration(WHERE, new AxisConfiguration({ position: "ValuePosition" }));
            },
            ".position_value",
            `must specify ${PART}.position_value for a ValuePosition`,
        );
    });

    it("requires a value position for a value", () => {
        assert_invalid(
            () => {
                validate_axis_configuration(
                    WHERE,
                    new AxisConfiguration({ position: "ZeroPosition", position_value: 1 }),
                );
            },
            ".position_value",
            `can't specify ${PART}.position_value w/o a ValuePosition`,
        );
    });

    it("requires a ticks angle up to 90", () => {
        assert_invalid(
            () => {
                validate_axis_configuration(WHERE, new AxisConfiguration({ ticks_angle: 91 }));
            },
            ".ticks_angle",
            `too high ${PART}.ticks_angle: 91.0\nis not at most: 90`,
        );
    });

    it("validates its scale", () => {
        assert_invalid(
            () => {
                validate_axis_configuration(WHERE, new AxisConfiguration({ scale: { ticks_digits: -2 } }));
            },
            ".scale.ticks_digits",
            `too low ${PART}.scale.ticks_digits: -2\nis not at least: 0`,
        );
    });
});

describe("validate_line_configuration", () => {
    it("requires a positive width", () => {
        assert_invalid(
            () => {
                validate_line_configuration(WHERE, new LineConfiguration({ width: 0 }));
            },
            ".width",
            `too low ${PART}.width: 0.0\nis not above: 0`,
        );
    });
});

describe("validate_bands_configuration", () => {
    const linear_axis = new AxisConfiguration();
    const log_axis = new AxisConfiguration({ scale: { log_base: "Log10Base" } });

    it("accepts offsets in order", () => {
        validate_bands_configuration(
            WHERE,
            new BandsConfiguration({ low: { offset: 0.5 }, middle: { offset: 1 }, high: { offset: 2 } }),
            log_axis,
        );
    });

    it("requires positive offsets along a log scale axis", () => {
        validate_bands_configuration(WHERE, new BandsConfiguration({ middle: { offset: 0 } }), linear_axis);
        validate_bands_configuration(WHERE, new BandsConfiguration({ middle: { offset: 0 } }));
        assert_invalid(
            () => {
                validate_bands_configuration(WHERE, new BandsConfiguration({ middle: { offset: 0 } }), log_axis);
            },
            ".middle.offset",
            `too low ${PART}.middle.offset: 0.0\nis not above: 0`,
        );
    });

    it("requires offsets in order", () => {
        assert_invalid(
            () => {
                validate_bands_configuration(
                    WHERE,
                    new BandsConfiguration({ low: { offset: 2 }, high: { offset: 1 } }),
                    linear_axis,
                );
            },
            ".low.offset",
            `range low limit ${PART}.low.offset: 2.0\nis not below high limit ${PART}.high.offset: 1.0`,
        );
    });
});

describe("AXIS_FIELD_HIDERS", () => {
    it("are of the leaf fields of an axis, in their order in the schema", () => {
        assert.deepEqual(
            AXIS_FIELD_HIDERS.map(([axis_path]) => axis_path),
            leaf_field_paths("AxisConfiguration"),
        );
    });
});

describe("AXIS_FACTS", () => {
    it("are of the axes of each kind of graph configuration which has any", () => {
        const axes_per_kind = [...MODEL.definitions.keys()]
            .filter((name) => name.endsWith("GraphConfiguration") && MODEL.definitions.get(name)?.kind === "struct")
            .map((name): [string, string[]] => [
                name,
                struct_named(MODEL, name)
                    .fields.filter((field) => field.type.kind === "struct" && field.type.name === "AxisConfiguration")
                    .map((field) => field.name),
            ])
            .filter(([, axis_fields]) => axis_fields.length > 0);
        assert.deepEqual(
            [...AXIS_FACTS].map(([kind, facts]) => [kind, [...facts.keys()]]).sort(),
            axes_per_kind.sort(),
        );
    });
});

describe("is_specified_field", () => {
    it("compares a field with the default configuration of the same kind of graph", () => {
        const configuration = new PointsGraphConfiguration();
        assert.equal(is_specified_field(configuration, { path: "x_axis.position" }), false);
        assert.equal(is_specified_field(configuration, { path: "x_axis.ticks_font.size" }), false);

        configuration.x_axis.position = "EdgePosition";
        configuration.x_axis.ticks_font.size = 20;
        assert.equal(is_specified_field(configuration, { path: "x_axis.position" }), true);
        assert.equal(is_specified_field(configuration, { path: "x_axis.ticks_font.size" }), true);
        assert.equal(is_specified_field(configuration, { path: "y_axis.position" }), false);
    });

    it("rejects a path which isn't a field of the configuration", () => {
        assert.throws(() => is_specified_field(new PointsGraphConfiguration(), { path: "x_axis.color" }), {
            name: "InvalidGraphError",
            message: "not a field of the configuration: x_axis.color",
        });
    });
});

describe("irrelevant_axis_field_reason", () => {
    const axis = new AxisConfiguration();

    it("gives no reason for a field of an axis which the graph draws whole", () => {
        for (const [axis_path] of AXIS_FIELD_HIDERS) {
            assert.equal(irrelevant_axis_field_reason("x_axis", axis, axis_path, {}), null, axis_path);
        }
    });

    it("gives the reason of the first fact which the field needs and doesn't hold", () => {
        const facts = { no_ticks_reason: "for no ticks", not_numeric_reason: "for no scale" };
        assert.equal(irrelevant_axis_field_reason("x_axis", axis, "scale.ticks_digits", facts), "for no ticks");
        assert.equal(irrelevant_axis_field_reason("x_axis", axis, "scale.percent", facts), "for no scale");
        assert.equal(irrelevant_axis_field_reason("x_axis", axis, "show_ticks", facts), "for no ticks");
        assert.equal(irrelevant_axis_field_reason("x_axis", axis, "ticks_font.size", facts), "for no ticks");
        assert.equal(irrelevant_axis_field_reason("x_axis", axis, "grid_color", facts), "for no scale");
        assert.equal(irrelevant_axis_field_reason("x_axis", axis, "position", facts), null);
        assert.equal(irrelevant_axis_field_reason("x_axis", axis, "title", facts), null);

        const position_facts = { not_positioned_reason: "for no position" };
        assert.equal(irrelevant_axis_field_reason("x_axis", axis, "position_value", position_facts), "for no position");
        const title_facts = { no_title_reason: "for no title" };
        assert.equal(irrelevant_axis_field_reason("x_axis", axis, "title_font.size", title_facts), "for no title");
    });

    it("gives no effect to the fields of the ticks if they are hidden, and to the grid color if the grid is", () => {
        const hidden_axis = new AxisConfiguration({ show_ticks: false, show_grid: false });
        const hidden_ticks_reason = "for graph.configuration.x_axis.show_ticks: false";
        assert.equal(irrelevant_axis_field_reason("x_axis", hidden_axis, "ticks_angle", {}), hidden_ticks_reason);
        assert.equal(
            irrelevant_axis_field_reason("x_axis", hidden_axis, "ticks_font.is_bold", {}),
            hidden_ticks_reason,
        );
        assert.equal(
            irrelevant_axis_field_reason("x_axis", hidden_axis, "scale.ticks_digits", {}),
            hidden_ticks_reason,
        );
        assert.equal(irrelevant_axis_field_reason("x_axis", hidden_axis, "show_ticks", {}), null);
        assert.equal(
            irrelevant_axis_field_reason("x_axis", hidden_axis, "grid_color", {}),
            "for graph.configuration.x_axis.show_grid: false",
        );
        assert.equal(irrelevant_axis_field_reason("x_axis", hidden_axis, "show_grid", {}), null);
    });

    it("rejects a path which isn't a leaf field of an axis", () => {
        assert.throws(() => irrelevant_axis_field_reason("x_axis", axis, "ticks_font", {}), {
            name: "InvalidGraphError",
            message: "not a leaf field of an axis: x_axis.ticks_font",
        });
    });
});

describe("validate_axis_fields", () => {
    it("accepts the specified fields which the graph draws", () => {
        const configuration = new PointsGraphConfiguration();
        configuration.x_axis.position = "EdgePosition";
        configuration.x_axis.ticks_angle = 45;
        validate_axis_fields(["configuration"], configuration, "x_axis");
    });

    it("accepts the fields left at the defaults of the kind of graph", () => {
        validate_axis_fields(["configuration"], new BarsGraphConfiguration(), "value_axis");
    });

    it("rejects the first specified field which the graph doesn't draw", () => {
        const configuration = new PointsGraphConfiguration();
        configuration.x_axis.show_ticks = false;
        configuration.x_axis.ticks_angle = 45;
        configuration.x_axis.ticks_font.size = 20;
        assert.throws(
            () => {
                validate_axis_fields(["configuration"], configuration, "x_axis");
            },
            (error: unknown) => {
                assert.ok(error instanceof InvalidGraphError);
                assert.equal(error.path, "graph.configuration.x_axis.ticks_angle");
                assert.equal(
                    error.message,
                    "no effect for specified graph.configuration.x_axis.ticks_angle\n" +
                        "for graph.configuration.x_axis.show_ticks: false",
                );
                return true;
            },
        );
    });
});

describe("validate_legend_configuration", () => {
    it("accepts the fields of a shown legend", () => {
        validate_legend_configuration(
            WHERE,
            new LegendConfiguration({
                show: true,
                width: 100,
                height: 1,
                column: 1,
                order: -1,
                font: { size: 8, is_italic: true },
                title_font: { size: 20, is_bold: false },
            }),
        );
    });

    it("requires a shown legend for its fields", () => {
        assert_invalid(
            () => {
                validate_legend_configuration(WHERE, new LegendConfiguration({ order: 1 }));
            },
            ".order",
            `can't specify ${PART}.order w/o ${PART}.show`,
        );
        assert_invalid(
            () => {
                validate_legend_configuration(WHERE, new LegendConfiguration({ title_font: { size: 10 } }));
            },
            ".title_font",
            `can't specify ${PART}.title_font w/o ${PART}.show`,
        );
        assert_invalid(
            () => {
                validate_legend_configuration(WHERE, new LegendConfiguration({ font: { is_bold: true } }));
            },
            ".font",
            `can't specify ${PART}.font w/o ${PART}.show`,
        );
        validate_legend_configuration(WHERE, new LegendConfiguration({ title_font: { size: 14, is_bold: true } }));
    });

    it("requires positive font sizes", () => {
        assert_invalid(
            () => {
                validate_legend_configuration(WHERE, new LegendConfiguration({ show: true, font: { size: 0 } }));
            },
            ".font.size",
            `too low ${PART}.font.size: 0\nis not above: 0`,
        );
    });

    it("requires a height up to 1", () => {
        assert_invalid(
            () => {
                validate_legend_configuration(WHERE, new LegendConfiguration({ show: true, height: 1.5 }));
            },
            ".height",
            `too high ${PART}.height: 1.5\nis not at most: 1`,
        );
    });

    it("requires a column from 1", () => {
        assert_invalid(
            () => {
                validate_legend_configuration(WHERE, new LegendConfiguration({ show: true, column: 0 }));
            },
            ".column",
            `too low ${PART}.column: 0\nis not at least: 1`,
        );
    });
});

describe("validate_sizes_configuration", () => {
    it("accepts a fixed size", () => {
        validate_sizes_configuration(WHERE, new SizesConfiguration({ fixed: 3 }));
    });

    it("rejects percents and ticks", () => {
        assert_invalid(
            () => {
                validate_sizes_configuration(WHERE, new SizesConfiguration({ scale: { percent: true } }));
            },
            ".scale.percent",
            `unsupported ${PART}.scale.percent\n(sizes are not shown as percents)`,
        );
        assert_invalid(
            () => {
                validate_sizes_configuration(WHERE, new SizesConfiguration({ scale: { ticks_digits: 1 } }));
            },
            ".scale.ticks_digits",
            `unsupported ${PART}.scale.ticks_digits\n(sizes are shown without ticks)`,
        );
    });

    it("requires a positive fixed size", () => {
        assert_invalid(
            () => {
                validate_sizes_configuration(WHERE, new SizesConfiguration({ fixed: 0 }));
            },
            ".fixed",
            `too low ${PART}.fixed: 0.0\nis not above: 0`,
        );
    });

    it("rejects a scale or a legend with a fixed size", () => {
        assert_invalid(
            () => {
                validate_sizes_configuration(WHERE, new SizesConfiguration({ fixed: 3, scale: { minimum: 1 } }));
            },
            ".fixed",
            `can't specify both ${PART}.fixed\nand ${PART}.scale`,
        );
        assert_invalid(
            () => {
                validate_sizes_configuration(WHERE, new SizesConfiguration({ fixed: 3, legend: { show: true } }));
            },
            ".fixed",
            `can't specify both ${PART}.fixed\nand ${PART}.legend.show`,
        );
    });

    it("requires a positive span", () => {
        assert_invalid(
            () => {
                validate_sizes_configuration(WHERE, new SizesConfiguration({ span: -1 }));
            },
            ".span",
            `too low ${PART}.span: -1.0\nis not above: 0`,
        );
    });
});

// Validate a colors configuration of some options.
function validate_colors(options: ColorsConfigurationOptions): void {
    validate_colors_configuration(WHERE, new ColorsConfiguration(options));
}

describe("validate_colors_configuration", () => {
    it("accepts a fixed color", () => {
        validate_colors({ fixed: "red" });
    });

    it("rejects a palette, a numeric scale or a legend with a fixed color", () => {
        assert_invalid(
            () => {
                validate_colors({ fixed: "red", palette: new AutomaticColors() });
            },
            ".fixed",
            `can't specify both ${PART}.fixed\nand ${PART}.palette`,
        );
        assert_invalid(
            () => {
                validate_colors({ fixed: "red", scale: { percent: true } });
            },
            ".fixed",
            `can't specify both ${PART}.fixed\nand any of ${PART}.scale.(minimum,maximum,log_base,percent)`,
        );
        assert_invalid(
            () => {
                validate_colors({ fixed: "red", legend: { show: true } });
            },
            ".fixed",
            `can't specify both ${PART}.fixed\nand ${PART}.legend.show`,
        );
    });

    it("requires a valid fixed color", () => {
        assert_invalid(
            () => {
                validate_colors({ fixed: "Oobleck" });
            },
            ".fixed",
            `invalid ${PART}.fixed: Oobleck`,
        );
    });

    it("accepts colors by density only where they can be", () => {
        validate_colors_configuration(WHERE, new ColorsConfiguration({ by_density: true }), true);
        validate_colors_configuration(
            WHERE,
            new ColorsConfiguration({ by_density: true, palette: new NamedPalette({ name: "Viridis" }) }),
            true,
        );
        assert_invalid(
            () => {
                validate_colors({ by_density: true });
            },
            ".by_density",
            `can't specify ${PART}.by_density`,
        );
    });

    it("rejects a fixed color or a categorical palette with colors by density", () => {
        assert_invalid(
            () => {
                validate_colors_configuration(WHERE, new ColorsConfiguration({ by_density: true, fixed: "red" }), true);
            },
            ".by_density",
            `can't specify both ${PART}.by_density\nand ${PART}.fixed`,
        );
        assert_invalid(
            () => {
                validate_colors_configuration(
                    WHERE,
                    new ColorsConfiguration({ by_density: true, palette: new AutomaticColors() }),
                    true,
                );
            },
            ".palette",
            `can't specify both categorical ${PART}.palette\nand ${PART}.by_density`,
        );
    });

    it("requires a valid empty color of automatic colors, if any", () => {
        validate_colors({ palette: new AutomaticColors({ empty_color: null }) });
        assert_invalid(
            () => {
                validate_colors({ palette: new AutomaticColors({ empty_color: "Oobleck" }) });
            },
            ".palette.empty_color",
            `invalid ${PART}.palette.empty_color: Oobleck`,
        );
    });

    it("validates the name of a named palette", () => {
        validate_colors({ palette: new NamedPalette({ name: "RdBu_r_c:0.2:0.2_o:0.01:magenta_u:0.01:darkgreen" }) });
        assert_invalid(
            () => {
                validate_colors({ palette: new NamedPalette({ name: "Bleus_r" }) });
            },
            ".palette.name",
            `invalid ${PART}.palette.name: Bleus`,
        );
    });

    it("accepts a valid continuous palette", () => {
        validate_colors({
            palette: new ContinuousPalette({ values: [1, 2, 2, 3], colors: ["red", "green", "blue", "white"] }),
            scale: { log_base: "Log10Base" },
        });
    });

    it("requires values and a color for each in a continuous palette", () => {
        assert_invalid(
            () => {
                validate_colors({ palette: new ContinuousPalette({ values: [], colors: [] }) });
            },
            ".palette.values",
            `empty vector ${PART}.palette.values`,
        );
        assert_invalid(
            () => {
                validate_colors({ palette: new ContinuousPalette({ values: [0, 1], colors: ["red"] }) });
            },
            ".palette.colors",
            `invalid length of ${PART}.palette.colors: 1\nis different from length of ${PART}.palette.values: 2`,
        );
    });

    it("requires ordered values of a continuous palette", () => {
        assert_invalid(
            () => {
                validate_colors({
                    palette: new ContinuousPalette({ values: [0, 2, 1], colors: ["red", "green", "blue"] }),
                });
            },
            ".palette.values[1]",
            `palette value ${PART}.palette.values[1]: 2.0\nis above value ${PART}.palette.values[2]: 1.0`,
        );
        assert_invalid(
            () => {
                validate_colors({ palette: new ContinuousPalette({ values: [1, 1], colors: ["red", "blue"] }) });
            },
            ".palette.values[0]",
            `range low limit ${PART}.palette.values[0]: 1.0\nis not below high limit ${PART}.palette.values[1]: 1.0`,
        );
    });

    it("requires valid colors of a continuous palette", () => {
        assert_invalid(
            () => {
                validate_colors({ palette: new ContinuousPalette({ values: [0, 1], colors: ["red", "Oobleck"] }) });
            },
            ".palette.colors[1]",
            `invalid ${PART}.palette.colors[1]: Oobleck`,
        );
    });

    it("requires values of a continuous palette which have a log along a log scale", () => {
        assert_invalid(
            () => {
                validate_colors({
                    palette: new ContinuousPalette({ values: [0, 1], colors: ["red", "blue"] }),
                    scale: { log_base: "Log2Base" },
                });
            },
            ".palette.values[0]",
            `too low (${PART}.palette.values[0] + ${PART}.scale.log_regularization): 0.0\nis not above: 0`,
        );
    });

    it("accepts a valid categorical palette", () => {
        validate_colors({ palette: new CategoricalPalette({ categories: ["a", "b"], colors: ["red", "blue"] }) });
    });

    it("requires distinct categories and a color for each in a categorical palette", () => {
        assert_invalid(
            () => {
                validate_colors({ palette: new CategoricalPalette({ categories: [], colors: [] }) });
            },
            ".palette",
            `empty dict ${PART}.palette`,
        );
        assert_invalid(
            () => {
                validate_colors({ palette: new CategoricalPalette({ categories: ["a", "b"], colors: ["red"] }) });
            },
            ".palette.colors",
            `invalid length of ${PART}.palette.colors: 1\nis different from length of ${PART}.palette.categories: 2`,
        );
        assert_invalid(
            () => {
                validate_colors({
                    palette: new CategoricalPalette({ categories: ["a", "b", "a"], colors: ["red", "green", "blue"] }),
                });
            },
            ".palette.categories[2]",
            `duplicate category ${PART}.palette.categories[2]: a`,
        );
    });

    it("accepts a valid computed categorical palette", () => {
        validate_colors({ palette: categorical_palette(["b", "a", "b", ""]) });
        validate_colors({ palette: categorical_palette(["a"], { palette: "Reds_r_o:0.1:transparent" }) });
        validate_colors({
            palette: categorical_palette(["a"], {
                palette: [
                    [-1, "red"],
                    [1, "blue"],
                ],
            }),
        });
    });

    it("requires categories, a valid color scale and a valid empty color in a computed categorical palette", () => {
        assert_invalid(
            () => {
                validate_colors({ palette: categorical_palette([]) });
            },
            ".palette.categories",
            `empty vector ${PART}.palette.categories`,
        );
        assert_invalid(
            () => {
                validate_colors({ palette: categorical_palette(["a"], { palette: "Plaid" }) });
            },
            ".palette.palette.name",
            `invalid ${PART}.palette.palette.name: Plaid`,
        );
        assert_invalid(
            () => {
                validate_colors({
                    palette: categorical_palette(["a"], {
                        palette: new ContinuousPalette({ values: [1, 1], colors: ["red", "blue"] }),
                    }),
                });
            },
            ".palette.palette.values[0]",
            `range low limit ${PART}.palette.palette.values[0]: 1.0\n` +
                `is not below high limit ${PART}.palette.palette.values[1]: 1.0`,
        );
        assert_invalid(
            () => {
                validate_colors({ palette: categorical_palette(["a"], { empty_color: "Oobleck" }) });
            },
            ".palette.empty_color",
            `invalid ${PART}.palette.empty_color: Oobleck`,
        );
        assert_invalid(
            () => {
                validate_colors({ palette: categorical_palette(["a", ""], { empty_color: null }) });
            },
            ".palette.categories[1]",
            `empty ${PART}.palette.categories[1]\nfor ${PART}.palette.empty_color: null`,
        );
    });

    it("rejects a numeric scale with a categorical palette", () => {
        for (const palette of [
            new CategoricalPalette({ categories: ["a"], colors: ["red"] }),
            categorical_palette(["a"]),
        ]) {
            assert_invalid(
                () => {
                    validate_colors({ palette, scale: { minimum: 0 } });
                },
                ".palette",
                `can't specify both categorical ${PART}.palette\n` +
                    `and any of ${PART}.scale.(minimum,maximum,log_base,percent)`,
            );
        }
    });
});

describe("validate_named_palette", () => {
    // Check that a palette name has an invalid suffix.
    function assert_invalid_suffix(name: string): void {
        assert_invalid(
            () => {
                validate_named_palette([...WHERE, "name"], name);
            },
            ".name",
            `invalid ${PART}.name: ${name}`,
        );
    }

    it("accepts the suffixes", () => {
        for (const name of ["Blues_r", "Blues_z:0.3:0.2", "RdBu_c:0:0.5", "Reds_o:0.01:magenta", "Reds_u:0.5:#00f"]) {
            validate_named_palette(WHERE, name);
        }
    });

    it("rejects a bad suffix", () => {
        for (const name of [
            "Blues_",
            "Blues_r:1",
            "Blues_x:0.1:0.2",
            "Blues_z:0.1",
            "Blues_z:0.1:0.2:0.3",
            "Blues_z:1:0.2",
            "Blues_c:0.1: ",
            "Blues_o:0.1:Oobleck",
            "Blues_u:-0.1:red",
        ]) {
            assert_invalid_suffix(name);
        }
    });
});

describe("validate_hover_lines_length", () => {
    it("requires an entry per entity in each line", () => {
        const lines = [new VectorHoverValues({ values: [1, 2] }), new VectorHoverValues({ values: ["a"] })];
        assert_invalid(
            () => {
                validate_hover_lines_length(WHERE, lines, ["data", "x"], 2);
            },
            ".hover_lines[1]",
            `invalid length of ${PART}.hover_lines[1]: 1\nis different from length of graph.data.x: 2`,
        );
    });
});

describe("validate_hover_lines_size", () => {
    it("requires an entry per cell in each line", () => {
        const lines = [new MatrixHoverTexts({ texts: [["a", "b"]] }), new MatrixHoverValues({ values: [[1], [2]] })];
        validate_hover_lines_size(WHERE, lines.slice(0, 1), ["data", "entries", "matrix"], { rows: 1, columns: 2 });
        assert_invalid(
            () => {
                validate_hover_lines_size(WHERE, lines, ["data", "entries", "matrix"], { rows: 1, columns: 2 });
            },
            ".hover_lines[1]",
            `invalid size of ${PART}.hover_lines[1]: (2, 1)\n` +
                "is different from size of graph.data.entries.matrix: (1, 2)",
        );
    });
});

describe("validate_some_are_shown", () => {
    it("accepts parts of which some are shown", () => {
        validate_some_are_shown(WHERE, [{ is_shown: false }, { is_shown: true }]);
    });

    it("requires some shown parts", () => {
        assert_invalid(
            () => {
                validate_some_are_shown(WHERE, [{ is_shown: false }, { is_shown: false }]);
            },
            "",
            `no is_shown ${PART}`,
        );
    });
});

describe("validate_entities_order", () => {
    it("requires an entry per entity", () => {
        validate_entities_order(WHERE, new VectorEntitiesData({ order: [1, 0] }), ["data", "x"], 2, {
            is_ordered: true,
        });
        assert_invalid(
            () => {
                validate_entities_order(WHERE, new VectorEntitiesData({ order: [0] }), ["data", "x"], 2, {
                    is_ordered: true,
                });
            },
            ".order",
            `invalid length of ${PART}.order: 1\nis different from length of graph.data.x: 2`,
        );
    });

    it("rejects an order which the graph would ignore", () => {
        validate_entities_order(WHERE, new VectorEntitiesData(), ["data", "x"], 2, { is_ordered: false });
        assert_invalid(
            () => {
                validate_entities_order(WHERE, new VectorEntitiesData({ order: [1, 0] }), ["data", "x"], 2, {
                    is_ordered: false,
                });
            },
            ".order",
            `no effect for specified ${PART}.order`,
        );
    });
});

describe("float32_text", () => {
    it("writes the shortest text which reads back as the same Float32", () => {
        assert.equal(float32_text(6664.869694234546), "6664.8696");
        assert.equal(float32_text(Math.fround(6664.87)), "6664.87");
        assert.equal(float32_text(-100000), "-100000");
        assert.equal(float32_text(1e37), "1e+37");
        assert.equal(float32_text(3.162277720336775e-37), "3.1622777e-37");
        assert.equal(float32_text(0.1), "0.1");
        assert.equal(float32_text(Math.fround(301 / 3)), "100.333336");
    });

    it("writes a number beyond the Float32 range in full", () => {
        assert.equal(float32_text(1e39), "1e+39");
        assert.equal(float32_text(-1.5e300), "-1.5e+300");
    });
});

describe("round_to_even", () => {
    it("rounds to the nearest integer, and a number halfway between two integers to the even one", () => {
        assert.deepEqual(
            [0.4, 0.5, 0.6, 1.5, 2.5, 3.5, -0.5, -1.5, -2.5, 7].map((value) => round_to_even(value)),
            [0, 0, 1, 2, 2, 4, -0, -2, -2, 7],
        );
    });
});

describe("the trigonometry in degrees", () => {
    it("is exact at the multiples of 90", () => {
        for (const [degrees, sine, cosine] of [
            [0, 0, 1],
            [90, 1, 0],
            [180, 0, -1],
            [270, -1, 0],
            [360, 0, 1],
            [-90, -1, 0],
            [-180, -0, -1],
            [450, 1, 0],
        ]) {
            assert.equal(sind(degrees as number), sine, `sind(${String(degrees)})`);
            assert.equal(cosd(degrees as number), cosine, `cosd(${String(degrees)})`);
        }
        assert.ok(Object.is(sind(-180), -0));
    });

    it("is near the sine and cosine elsewhere", () => {
        for (let degrees = -350; degrees <= 350; degrees += 25) {
            const radians = (degrees * Math.PI) / 180;
            assert.ok(Math.abs(sind(degrees) - Math.sin(radians)) < 1e-15, `sind(${String(degrees)})`);
            assert.ok(Math.abs(cosd(degrees) - Math.cos(radians)) < 1e-15, `cosd(${String(degrees)})`);
        }
    });

    it("gives the angle of a direction", () => {
        assert.equal(atand(1, 1), 45);
        assert.equal(atand(-1, 0), -90);
        assert.equal(atand(0, -1), 180);
    });
});

describe("hover_lines_text", () => {
    // The hover text of each entry of some hover lines, all of which have an entry per entry.
    function hover_lines_texts(hover_lines: readonly VectorHoverLine[]): (string | null)[] {
        const [first_line] = hover_lines;
        const n_entries =
            first_line === undefined
                ? 0
                : first_line.kind === "VectorHoverTexts"
                  ? first_line.texts.length
                  : first_line.values.length;
        return Array.from({ length: n_entries }, (_value, index) => hover_lines_text(hover_lines, index));
    }

    it("is null without lines", () => {
        assert.equal(hover_lines_text([], 0), null);
    });

    it("joins the lines of each entry, without repeating a line", () => {
        assert.deepEqual(
            hover_lines_texts([
                new VectorHoverTexts({ texts: ["a", "b"] }),
                new VectorHoverValues({ values: ["c", "d"], title: "T" }),
                new VectorHoverValues({ values: ["a", "e"] }),
            ]),
            ["a<br>T: c", "b<br>T: d<br>e"],
        );
    });

    it("joins the lines of each entry without its empty lines", () => {
        assert.deepEqual(
            hover_lines_texts([
                new VectorHoverTexts({ texts: ["", "a<br>b"] }),
                new VectorHoverTexts({ texts: ["c<br><br>d", "b<br>"] }),
            ]),
            ["c<br>d", "a<br>b"],
        );
    });

    it("shows floating point numbers with 3 significant digits, and integers in full", () => {
        assert.deepEqual(hover_lines_texts([new VectorHoverValues({ values: [2.5, 0.125], title: "T" })]), [
            "T: 2.50",
            "T: 0.125",
        ]);
        assert.deepEqual(hover_lines_texts([new VectorHoverValues({ values: new Int32Array([12345, -7]) })]), [
            "12345",
            "-7",
        ]);
    });

    it("shows numbers by their format", () => {
        for (const [hover_format, texts] of [
            [new NumberFormat({ digits: 1 }), ["0.3", "12\u202F345.0"]],
            [new PercentFormat({ sigdigits: 2, separated: false }), ["25%", "1200000%"]],
            [new ScientificFormat({ digits: 2 }), ["2.50e-01", "1.23e+04"]],
            [new LogFormat({ format: new NumberFormat({ sigdigits: 2 }), log_base: null }), ["0.25", "12\u202F000"]],
        ] as const) {
            assert.deepEqual(
                hover_lines_texts([new VectorHoverValues({ values: new Float64Array([0.25, 12345]), hover_format })]),
                texts,
            );
        }
    });

    it("shows the exponent of a positive number by a log format", () => {
        const hover_format = new LogFormat({ format: new NumberFormat({ digits: 2 }), log_base: "Log2Base" });
        assert.deepEqual(hover_lines_texts([new VectorHoverValues({ values: [4, 0, -1], hover_format })]), [
            "4.00 (<sub>2</sub>2.00)",
            "0.00",
            "-1.00",
        ]);
        hover_format.log_base = "Log10Base";
        hover_format.percent = true;
        assert.deepEqual(hover_lines_texts([new VectorHoverValues({ values: [0.5], hover_format })]), [
            "0.50 (<sub>10</sub>1.70)",
        ]);
    });
});

describe("validate_hover_formats", () => {
    it("accepts the formats of numbers", () => {
        validate_hover_formats(WHERE, [
            new VectorHoverTexts({ texts: ["a"] }),
            new VectorHoverValues({ values: ["a"] }),
            new VectorHoverValues({ values: [1], hover_format: new NumberFormat({ digits: 0 }) }),
            new VectorHoverValues({ values: [1], hover_format: new PercentFormat({ sigdigits: 1 }) }),
            new VectorHoverValues({ values: [1], hover_format: new ScientificFormat({ digits: 0 }) }),
        ]);
    });

    it("requires numbers", () => {
        assert_invalid(
            () => {
                validate_hover_formats(WHERE, [
                    new VectorHoverValues({ values: ["a"], hover_format: new NumberFormat({ digits: 1 }) }),
                ]);
            },
            ".hover_lines[0].hover_format",
            `can't specify ${PART}.hover_lines[0].hover_format\nfor the strings in ${PART}.hover_lines[0].values`,
        );
    });

    it("of the cells of a matrix accept the formats of numbers, and require numbers", () => {
        validate_hover_formats(WHERE, [
            new MatrixHoverTexts({ texts: [["a"]] }),
            new MatrixHoverValues({ values: [["a"]] }),
            new MatrixHoverValues({ values: [[1]], hover_format: new NumberFormat({ digits: 0 }) }),
        ]);
        assert_invalid(
            () => {
                validate_hover_formats(WHERE, [
                    new MatrixHoverValues({ values: [["a"]], hover_format: new NumberFormat({ digits: 1 }) }),
                ]);
            },
            ".hover_lines[0].hover_format",
            `can't specify ${PART}.hover_lines[0].hover_format\nfor the strings in ${PART}.hover_lines[0].values`,
        );
    });

    it("requires either digits or significant digits", () => {
        assert_invalid(
            () => {
                validate_hover_formats(WHERE, [
                    new VectorHoverValues({ values: [1], hover_format: new NumberFormat({ digits: 1, sigdigits: 1 }) }),
                ]);
            },
            ".hover_lines[0].hover_format.digits",
            `can't specify both ${PART}.hover_lines[0].hover_format.digits\n` +
                `and ${PART}.hover_lines[0].hover_format.sigdigits`,
        );
        assert_invalid(
            () => {
                validate_hover_formats(WHERE, [
                    new VectorHoverValues({ values: [1], hover_format: new PercentFormat() }),
                ]);
            },
            ".hover_lines[0].hover_format.digits",
            `must specify ${PART}.hover_lines[0].hover_format.digits\n` +
                `or ${PART}.hover_lines[0].hover_format.sigdigits`,
        );
    });

    it("requires valid numbers of digits", () => {
        assert_invalid(
            () => {
                validate_hover_formats(WHERE, [
                    new VectorHoverValues({ values: [1], hover_format: new NumberFormat({ digits: -1 }) }),
                ]);
            },
            ".hover_lines[0].hover_format.digits",
            `too low ${PART}.hover_lines[0].hover_format.digits: -1\nis not at least: 0`,
        );
        assert_invalid(
            () => {
                validate_hover_formats(WHERE, [
                    new VectorHoverValues({ values: [1], hover_format: new NumberFormat({ sigdigits: 0 }) }),
                ]);
            },
            ".hover_lines[0].hover_format.sigdigits",
            `too low ${PART}.hover_lines[0].hover_format.sigdigits: 0\nis not at least: 1`,
        );
        assert_invalid(
            () => {
                validate_hover_formats(WHERE, [
                    new VectorHoverValues({
                        values: [1],
                        hover_format: new LogFormat({
                            format: new ScientificFormat({ digits: -1 }),
                            log_base: "Log10Base",
                        }),
                    }),
                ]);
            },
            ".hover_lines[0].hover_format.format.digits",
            `too low ${PART}.hover_lines[0].hover_format.format.digits: -1\nis not at least: 0`,
        );
    });
});

describe("parts_hover", () => {
    it("joins parts without repeating their lines", () => {
        assert.equal(parts_hover(null, null), null);
        assert.equal(parts_hover("a<br>b", null, "b"), "a<br>b");
        assert.equal(parts_hover("", null, "d<br><br>e"), "d<br>e");
        assert.equal(parts_hover(null, "c<br><br>c", "c"), "c<br><br>c");
    });
});

describe("hovered_point_index", () => {
    it("is the index of a point of the trace", () => {
        assert.equal(hovered_point_index(0, 1), 0);
        assert.equal(hovered_point_index(4, 5), 4);
    });

    it("rejects anything else", () => {
        for (const point_number of [-1, 0.5, [0, 1]]) {
            assert.throws(
                () => hovered_point_index(point_number, 5),
                new Error(`invalid number of a hovered point: ${JSON.stringify(point_number)}`),
            );
        }
        assert.throws(() => hovered_point_index(5, 5), new Error("no point 5 in the 5 points of the hovered trace"));
    });
});
