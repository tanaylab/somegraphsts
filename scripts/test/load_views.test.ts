import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { SchemaError } from "../generator/load_schema.ts";
import { type Json, real_model_with_views, real_schema_file, real_views_with, VIEWS } from "./schema_builders.ts";

describe("with_views", () => {
    it("loads the views of every graph kind", () => {
        const model = real_model_with_views(real_schema_file(VIEWS).schema);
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
            views: real_views_with((views) => {
                (views.PointsGraph as Json).x_axis = { view: "axis", doc: "No paths." };
            }),
            path: `${VIEWS}#/views/PointsGraph/x_axis`,
        },
        {
            name: "another version",
            views: real_views_with((_views, file) => {
                file.version = "0.9";
            }),
            path: `${VIEWS}#/version`,
        },
        {
            name: "an unknown graph kind",
            views: real_views_with((views) => {
                views.PieGraph = {};
            }),
            path: `${VIEWS}#/views/PieGraph`,
        },
        {
            name: "a path to a missing field",
            views: real_views_with((views) => {
                (views.PointsGraph?.x_axis as Json).values = "data.z";
            }),
            path: `${VIEWS}#/views/PointsGraph/x_axis/values`,
        },
        {
            name: "a path through a field which isn't a struct",
            views: real_views_with((views) => {
                (views.PointsGraph?.x_axis as Json).values = "data.x.y";
            }),
            path: `${VIEWS}#/views/PointsGraph/x_axis/values`,
        },
        {
            name: "a list of parts which isn't an array of structs",
            views: real_views_with((views) => {
                (views.LinesGraph?.lines as Json).array = "data";
            }),
            path: `${VIEWS}#/views/LinesGraph/lines/array`,
        },
        {
            name: "a list of parts whose path goes through an array",
            views: real_views_with((views) => {
                (views.LinesGraph?.lines as Json).array = "data.lines.points";
            }),
            path: `${VIEWS}#/views/LinesGraph/lines/array`,
        },
        {
            name: "parts without their entities field",
            views: real_views_with((views) => {
                (views.LinesGraph?.lines as Json).entities = "dots";
            }),
            path: `${VIEWS}#/views/LinesGraph/lines/entities`,
        },
        {
            name: "a role the part lacks",
            views: real_views_with((views) => {
                const roles = (views.LinesGraph?.lines as Json).roles as Record<string, Json>;
                (roles.x as Json).values = "z";
            }),
            path: `${VIEWS}#/views/LinesGraph/lines/roles/x/values`,
        },
        {
            name: "a role's configuration outside the graph",
            views: real_views_with((views) => {
                const roles = (views.LinesGraph?.lines as Json).roles as Record<string, Json>;
                (roles.x as Json).configuration = "configuration.z_axis";
            }),
            path: `${VIEWS}#/views/LinesGraph/lines/roles/x/configuration`,
        },
        {
            name: "annotation values outside the annotation",
            views: real_views_with((views) => {
                (views.BarsGraph?.annotations as Json).values = "data.values";
            }),
            path: `${VIEWS}#/views/BarsGraph/annotations/values`,
        },
        {
            name: "a doc referring to an unknown definition",
            views: real_views_with((views) => {
                (views.PointsGraph?.x_axis as Json).doc = "The {Nothing}.";
            }),
            path: `${VIEWS}#/views/PointsGraph/x_axis/doc`,
        },
    ];
    for (const { name, views, path } of cases) {
        it(`rejects ${name}`, () => {
            assert.throws(
                () => real_model_with_views(views),
                (error: unknown) => error instanceof SchemaError && error.path === path,
            );
        });
    }
});
