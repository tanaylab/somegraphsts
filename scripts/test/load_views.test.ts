import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { describe, it } from "node:test";

import { load_schema, SchemaError, type SchemaFile } from "../generator/load_schema.ts";
import { with_views } from "../generator/load_views.ts";
import type { Model } from "../generator/model.ts";

type Json = Record<string, unknown>;

const SCHEMA = join(import.meta.dirname, "..", "..", "schema");
const VIEWS = "somegraphs.views.json";

// A file of the schema directory.
function schema_file(name: string): SchemaFile {
    return { name: basename(name), schema: JSON.parse(readFileSync(join(SCHEMA, name), "utf8")) };
}

const MODEL = load_schema(schema_file("somegraphs.schema.json"), schema_file("somegraphs.outputs.schema.json"));
const VIEWS_SCHEMA = schema_file("somegraphs.views.schema.json");

// The model with the views of a views file.
function loaded(views: unknown): Model {
    return with_views(MODEL, { name: VIEWS, schema: views }, VIEWS_SCHEMA);
}

// A copy of the real views file, changed by `change`.
function views_with(change: (views: Record<string, Record<string, Json>>, file: Json) => void): Json {
    const file = structuredClone(schema_file(VIEWS).schema) as Json;
    change(file.views as Record<string, Record<string, Json>>, file);
    return file;
}

describe("with_views", () => {
    it("loads the views of every graph kind", () => {
        const model = loaded(schema_file(VIEWS).schema);
        assert.deepEqual(
            [...model.views.keys()],
            model.graphs.map((graph) => graph.name),
        );
        const x_axis = model.views.get("PointsGraph")?.find((view) => view.name === "x_axis");
        assert.deepEqual(x_axis && { ...x_axis, doc: [] }, {
            name: "x_axis",
            doc: [],
            view: "axis",
            values: ["data", "x"],
            entities: ["data", "points", "entities"],
            configuration: ["configuration", "x_axis"],
        });
        const lines = model.views.get("LinesGraph")?.find((view) => view.name === "lines");
        assert.equal(lines?.view, "parts");
        assert.equal(lines.entities, "points");
        assert.deepEqual(
            lines.roles.map((role) => [role.name, role.values, role.configuration]),
            [
                ["x", ["x"], ["configuration", "x_axis"]],
                ["y", ["y"], ["configuration", "y_axis"]],
            ],
        );
    });

    const cases: { name: string; views: Json; path: string }[] = [
        {
            name: "a file invalid by its schema",
            views: views_with((views) => {
                (views.PointsGraph as Json).x_axis = { view: "axis", doc: "No paths." };
            }),
            path: `${VIEWS}#/views/PointsGraph/x_axis`,
        },
        {
            name: "another version",
            views: views_with((_views, file) => {
                file.version = "0.9";
            }),
            path: `${VIEWS}#/version`,
        },
        {
            name: "an unknown graph kind",
            views: views_with((views) => {
                views.PieGraph = {};
            }),
            path: `${VIEWS}#/views/PieGraph`,
        },
        {
            name: "a path to a missing field",
            views: views_with((views) => {
                (views.PointsGraph?.x_axis as Json).values = "data.z";
            }),
            path: `${VIEWS}#/views/PointsGraph/x_axis/values`,
        },
        {
            name: "a path through a field which isn't a struct",
            views: views_with((views) => {
                (views.PointsGraph?.x_axis as Json).values = "data.x.y";
            }),
            path: `${VIEWS}#/views/PointsGraph/x_axis/values`,
        },
        {
            name: "a list of parts which isn't an array of structs",
            views: views_with((views) => {
                (views.LinesGraph?.lines as Json).array = "data.lines.points";
            }),
            path: `${VIEWS}#/views/LinesGraph/lines/array`,
        },
        {
            name: "parts without their entities field",
            views: views_with((views) => {
                (views.LinesGraph?.lines as Json).entities = "dots";
            }),
            path: `${VIEWS}#/views/LinesGraph/lines/entities`,
        },
        {
            name: "a role the part lacks",
            views: views_with((views) => {
                const roles = (views.LinesGraph?.lines as Json).roles as Record<string, Json>;
                (roles.x as Json).values = "z";
            }),
            path: `${VIEWS}#/views/LinesGraph/lines/roles/x/values`,
        },
        {
            name: "a role's configuration outside the graph",
            views: views_with((views) => {
                const roles = (views.LinesGraph?.lines as Json).roles as Record<string, Json>;
                (roles.x as Json).configuration = "configuration.z_axis";
            }),
            path: `${VIEWS}#/views/LinesGraph/lines/roles/x/configuration`,
        },
        {
            name: "annotation values outside the annotation",
            views: views_with((views) => {
                (views.BarsGraph?.annotations as Json).values = "data.values";
            }),
            path: `${VIEWS}#/views/BarsGraph/annotations/values`,
        },
        {
            name: "a doc referring to an unknown definition",
            views: views_with((views) => {
                (views.PointsGraph?.x_axis as Json).doc = "The {Nothing}.";
            }),
            path: `${VIEWS}#/views/PointsGraph/x_axis/doc`,
        },
    ];
    for (const { name, views, path } of cases) {
        it(`rejects ${name}`, () => {
            assert.throws(
                () => loaded(views),
                (error: unknown) => error instanceof SchemaError && error.path === path,
            );
        });
    }
});
