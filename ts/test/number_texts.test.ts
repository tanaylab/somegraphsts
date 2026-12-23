import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import {
    log_hover_format,
    number_format,
    number_text,
    percent_format,
    percent_text,
    scientific_format,
    scientific_text,
} from "../src/render/number_texts.ts";
import { type HoverFormat, LogFormat } from "../src/schema/types.ts";

// A call of the number texts of SomeGraphs.jl's test, with its keywords.
interface NumberTextsCall {
    readonly function: "number_text" | "percent_text" | "scientific_text";
    readonly digits: number | null;
    readonly sigdigits: number | null;
    readonly separated: boolean;
}

// The values of SomeGraphs.jl's test of its number texts (as Julia writes them), and the text of each by each call, as
// SomeGraphs.jl's JavaScript gave them. The values include exact ties, negatives, zeros, carries, large and tiny
// magnitudes, and values exactly representable as `Float32`.
interface NumberTextsFixture {
    readonly calls: readonly NumberTextsCall[];
    readonly cases: readonly { readonly value: string; readonly texts: readonly string[] }[];
}

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, "number_texts.json"), "utf8")) as NumberTextsFixture;

describe("number_text", () => {
    it("writes a fixed number of digits", () => {
        assert.equal(number_text(0.125, { digits: 2 }), "0.13");
        assert.equal(number_text(-0.125, { digits: 2 }), "-0.13");
        assert.equal(number_text(2.5, { digits: 0 }), "3");
        assert.equal(number_text(3, { digits: 1 }), "3.0");
        assert.equal(number_text(-0.001, { digits: 2 }), "0.00");
        assert.equal(number_text(-0, { digits: 2 }), "0.00");
        assert.equal(number_text(1e21, { digits: 2, separated: false }), "1000000000000000000000.00");
        assert.equal(number_text(12345.6789, { digits: 4 }), "12\u202F345.678\u202F9");
    });

    it("writes a number of significant digits", () => {
        assert.equal(number_text(9.996, { sigdigits: 3 }), "10.0");
        assert.equal(number_text(1234, { sigdigits: 3, separated: false }), "1230");
        assert.equal(number_text(25, { sigdigits: 3 }), "25.0");
        assert.equal(number_text(0, { sigdigits: 3 }), "0.00");
        assert.equal(number_text(0.000123, { sigdigits: 3 }), "0.000\u202F123");
        assert.equal(number_text(-1e-10, { sigdigits: 2, separated: false }), "-0.00000000010");
        // Its floating `log10` rounds up to exactly 3, so the estimated decimal point is corrected.
        assert.equal(number_text(999.9999999999999, { sigdigits: 17, separated: false }), "999.99999999999989");
    });

    it("writes the values which aren't finite", () => {
        assert.equal(number_text(NaN, { digits: 2 }), "NaN");
        assert.equal(number_text(Infinity, { digits: 2 }), "Inf");
        assert.equal(number_text(-Infinity, { sigdigits: 3 }), "-Inf");
    });
});

describe("percent_text", () => {
    it("writes a fraction as a percent", () => {
        assert.equal(percent_text(0.25, { digits: 1 }), "25.0%");
        assert.equal(percent_text(0.00123, { sigdigits: 3 }), "0.123%");
        assert.equal(percent_text(-Infinity, { digits: 1 }), "-Inf");
    });
});

describe("scientific_text", () => {
    it("writes a value in scientific notation", () => {
        assert.equal(scientific_text(0.012345, { digits: 2 }), "1.23e-02");
        assert.equal(scientific_text(-98765, { digits: 1 }), "-9.9e+04");
        assert.equal(scientific_text(9.96, { digits: 1 }), "1.0e+01");
        assert.equal(scientific_text(0, { digits: 2 }), "0.00e+00");
        assert.equal(scientific_text(1.23456e123, { digits: 3 }), "1.235e+123");
        assert.equal(scientific_text(NaN, { digits: 2 }), "NaN");
    });
});

describe("the number texts' digits", () => {
    it("are exactly one of digits and sigdigits", () => {
        for (const options of [{}, { digits: 1, sigdigits: 2 }, { digits: null, sigdigits: null }]) {
            assert.throws(() => number_text(1, options), {
                name: "InvalidGraphError",
                message: "number_text: not exactly one of digits and sigdigits",
            });
        }
        assert.throws(() => percent_text(NaN, { digits: 1, sigdigits: 2 }), {
            name: "InvalidGraphError",
            message: "percent_text: not exactly one of digits and sigdigits",
        });
    });

    it("are integers of at least 0 digits or 1 significant digit", () => {
        assert.throws(() => number_text(1, { digits: -1 }), {
            name: "InvalidGraphError",
            message: "number_text.digits: expected an integer of at least 0, got number: -1",
        });
        assert.throws(() => percent_text(1, { sigdigits: 0 }), {
            name: "InvalidGraphError",
            message: "percent_text.sigdigits: expected an integer of at least 1, got number: 0",
        });
        assert.throws(() => number_text(1, { digits: 1.5 }), {
            name: "InvalidGraphError",
            message: "number_text.digits: expected an integer, got number: 1.5",
        });
        assert.throws(() => scientific_text(1, { digits: -1 }), {
            name: "InvalidGraphError",
            message: "scientific_text.digits: expected an integer of at least 0, got number: -1",
        });
    });
});

// The fields of a hover format, which `deepEqual` would skip, since they are private.
function format_fields(hover_format: HoverFormat): unknown {
    switch (hover_format.kind) {
        case "NumberFormat":
        case "PercentFormat":
            return [hover_format.kind, hover_format.digits, hover_format.sigdigits, hover_format.separated];
        case "ScientificFormat":
            return [hover_format.kind, hover_format.digits, hover_format.separated];
        case "LogFormat":
            return [hover_format.kind, format_fields(hover_format.format), hover_format.log_base, hover_format.percent];
    }
}

describe("the hover formats", () => {
    it("show each value by its number text", () => {
        assert.deepEqual(format_fields(number_format({ digits: 2 })), ["NumberFormat", 2, null, true]);
        assert.deepEqual(format_fields(number_format({ sigdigits: 3, separated: false })), [
            "NumberFormat",
            null,
            3,
            false,
        ]);
        assert.deepEqual(format_fields(percent_format({ sigdigits: 3 })), ["PercentFormat", null, 3, true]);
        assert.deepEqual(format_fields(scientific_format({ digits: 1 })), ["ScientificFormat", 1, true]);
    });

    it("check their digits as the number texts do", () => {
        assert.throws(() => number_format({}), {
            name: "InvalidGraphError",
            message: "number_format: not exactly one of digits and sigdigits",
        });
        assert.throws(() => percent_format({ sigdigits: 0 }), {
            name: "InvalidGraphError",
            message: "percent_format.sigdigits: expected an integer of at least 1, got number: 0",
        });
        assert.throws(() => scientific_format({ digits: -1 }), {
            name: "InvalidGraphError",
            message: "scientific_format.digits: expected an integer of at least 0, got number: -1",
        });
    });

    it("add an exponent in a log base, and only in one", () => {
        const hover_format = number_format({ sigdigits: 3 });
        const number_fields = format_fields(hover_format);
        assert.equal(log_hover_format(hover_format, { log_base: null }), hover_format);
        assert.deepEqual(format_fields(log_hover_format(hover_format, { log_base: "Log2Base" })), [
            "LogFormat",
            number_fields,
            "Log2Base",
            false,
        ]);
        const log_format = log_hover_format(hover_format, { log_base: "Log10Base", percent: true });
        assert.ok(log_format instanceof LogFormat);
        assert.deepEqual(format_fields(log_format), ["LogFormat", number_fields, "Log10Base", true]);
        assert.equal(log_hover_format(log_format, { log_base: null }), log_format);
        assert.throws(() => log_hover_format(log_format, { log_base: "Log2Base" }), {
            name: "InvalidGraphError",
            message: "log_hover_format.hover_format: has an exponent already",
        });
    });
});

describe("the number texts of SomeGraphs.jl", () => {
    it("are the same", () => {
        const mismatches: string[] = [];
        for (const { value: literal, texts } of FIXTURE.cases) {
            const value = Number(literal);
            FIXTURE.calls.forEach((call, index) => {
                const options = { digits: call.digits, sigdigits: call.sigdigits, separated: call.separated };
                let text: string;
                switch (call.function) {
                    case "number_text":
                        text = number_text(value, options);
                        break;
                    case "percent_text":
                        text = percent_text(value, options);
                        break;
                    case "scientific_text":
                        text = scientific_text(value, { digits: call.digits as number, separated: call.separated });
                        break;
                }
                if (text !== texts[index]) {
                    mismatches.push(`${call.function}(${literal}, ${JSON.stringify(options)}): ${text}`);
                }
            });
        }
        assert.equal(FIXTURE.cases.length * FIXTURE.calls.length, 222 * 54);
        assert.deepEqual(mismatches, []);
    });
});
