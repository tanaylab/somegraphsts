import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { with_constants } from "../generator/load_constants.ts";
import { SchemaError } from "../generator/load_schema.ts";
import type { Model } from "../generator/model.ts";
import { type Json, real_model, real_schema_file } from "./schema_builders.ts";

// The name of the real constants file.
const CONSTANTS = "somegraphs.constants.json";

// The model of the real schema files, with the constants of a constants file.
function real_model_with_constants(constants: unknown): Model {
    return with_constants(
        real_model(),
        { name: CONSTANTS, schema: constants },
        real_schema_file("somegraphs.constants.schema.json"),
        real_schema_file("somegraphs.schema.json"),
    );
}

// A copy of the real constants file, changed.
function real_constants_with(change: (constants: Record<string, Json>, file: Json) => void): Json {
    const file = structuredClone(real_schema_file(CONSTANTS).schema) as Json;
    change(file.constants as Record<string, Json>, file);
    return file;
}

describe("with_constants", () => {
    it("loads the constants with their types", () => {
        const model = real_model_with_constants(real_schema_file(CONSTANTS).schema);
        const types = new Map(model.constants.map((constant) => [constant.name, constant.type]));
        assert.deepEqual(types.get("EMPTY_CATEGORY_COLOR"), { kind: "scalar", scalar: "string", values: null });
        assert.deepEqual(types.get("DEFAULT_HOVER_FORMAT"), { kind: "definition", name: "NumberFormat" });
        assert.deepEqual(types.get("DENSITY_STYLES"), {
            kind: "array",
            element: { kind: "definition", name: "DistributionStyle" },
        });
        assert.deepEqual(types.get("NAMED_COLOR_SCALES"), {
            kind: "map",
            keys: null,
            value: {
                kind: "array",
                element: {
                    kind: "tuple",
                    elements: [
                        { kind: "scalar", scalar: "number", values: null },
                        { kind: "scalar", scalar: "string", values: null },
                    ],
                },
            },
        });
        assert.deepEqual(
            model.constants.filter((constant) => constant.is_public).map((constant) => constant.name),
            ["NAMED_COLOR_SCALES", "EMPTY_CATEGORY_COLOR", "DEFAULT_HOVER_FORMAT"],
        );
    });

    const cases: { name: string; constants: Json; path: string }[] = [
        {
            name: "a file invalid by its schema",
            constants: real_constants_with((constants) => {
                constants.NAN_TEXT = { doc: "No type.", public: false, value: "NaN" };
            }),
            path: `${CONSTANTS}#/constants/NAN_TEXT`,
        },
        {
            name: "another version",
            constants: real_constants_with((_constants, file) => {
                file.version = "0.9";
            }),
            path: `${CONSTANTS}#/version`,
        },
        {
            name: "a reference to another file",
            constants: real_constants_with((constants) => {
                (constants.DEFAULT_HOVER_FORMAT as Json).type = { $ref: "other.schema.json#/$defs/NumberFormat" };
            }),
            path: `${CONSTANTS}#/constants/DEFAULT_HOVER_FORMAT/type/$ref`,
        },
        {
            name: "a reference to an unknown definition",
            constants: real_constants_with((constants) => {
                (constants.DEFAULT_HOVER_FORMAT as Json).type = { $ref: "somegraphs.schema.json#/$defs/Nothing" };
            }),
            path: `${CONSTANTS}#/constants/DEFAULT_HOVER_FORMAT/type/$ref`,
        },
        {
            name: "a reference to a buffer",
            constants: real_constants_with((constants) => {
                (constants.DEFAULT_HOVER_FORMAT as Json).type = { $ref: "somegraphs.schema.json#/$defs/Buffer" };
            }),
            path: `${CONSTANTS}#/constants/DEFAULT_HOVER_FORMAT/type/$ref`,
        },
        {
            name: "values of an integer",
            constants: real_constants_with((constants) => {
                (constants.DIGITS_PER_GROUP as Json).type = { type: "integer", enum: ["3"] };
            }),
            path: `${CONSTANTS}#/constants/DIGITS_PER_GROUP/type/enum`,
        },
        {
            name: "a value invalid by its type",
            constants: real_constants_with((constants) => {
                (constants.DIGITS_PER_GROUP as Json).value = "3";
            }),
            path: `${CONSTANTS}#/constants/DIGITS_PER_GROUP/value`,
        },
        {
            name: "a tuple with a missing element",
            constants: real_constants_with((constants) => {
                ((constants.AXIS_FIELD_HIDERS as Json).value as unknown[])[1] = ["scale.maximum"];
            }),
            path: `${CONSTANTS}#/constants/AXIS_FIELD_HIDERS/value/1`,
        },
        {
            name: "a key which isn't one of the keys of a map",
            constants: real_constants_with((constants) => {
                const facts = (constants.AXIS_FACTS as Json).value as Record<string, Record<string, Json>>;
                (facts.BarsGraphConfiguration as Record<string, Json>).bar_axis = { no_scale: "always" };
            }),
            path: `${CONSTANTS}#/constants/AXIS_FACTS/value/BarsGraphConfiguration/bar_axis`,
        },
        {
            name: "a doc referring to an unknown definition",
            constants: real_constants_with((constants) => {
                (constants.NAN_TEXT as Json).doc = "The {Nothing}.";
            }),
            path: `${CONSTANTS}#/constants/NAN_TEXT/doc`,
        },
    ];
    for (const { name, constants, path } of cases) {
        it(`rejects ${name}`, () => {
            assert.throws(
                () => real_model_with_constants(constants),
                (error: unknown) => error instanceof SchemaError && error.path === path,
            );
        });
    }
});
