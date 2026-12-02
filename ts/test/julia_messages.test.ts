import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { message_path, our_message_of } from "./julia_messages.ts";

describe("our_message_of", () => {
    it("makes the indices of the paths 0-based", () => {
        assert.equal(
            our_message_of("ArgumentError: non-finite graph.data.lines[2].points.xs[7]: NaN"),
            "non-finite graph.data.lines[1].points.xs[6]: NaN",
        );
    });

    it("writes an expression which starts with an entry of a vector with the entry's own path", () => {
        assert.equal(
            our_message_of(
                "ArgumentError: too low graph.data.x.vector.([6] + " +
                    "graph.configuration.x_axis.scale.log_regularization): 0.0\nis not above: 0",
            ),
            "too low (graph.data.x.vector[5] + graph.configuration.x_axis.scale.log_regularization): 0.0\n" +
                "is not above: 0",
        );
    });
});

describe("message_path", () => {
    it("is the first path of the message", () => {
        assert.equal(
            message_path("too low (graph.data.x.vector[5] + graph.configuration.x_axis.scale.log_regularization): 0.0"),
            "graph.data.x.vector[5]",
        );
    });

    it("includes the first operand of an expression after the path", () => {
        assert.equal(
            message_path("same_scale requires graph.configuration.(x_axis.scale.log_base == y_axis.scale.log_base)"),
            "graph.configuration.x_axis.scale.log_base",
        );
    });

    it("requires a path", () => {
        assert.throws(() => message_path("no path"), new Error("no path in the message: no path"));
    });
});
