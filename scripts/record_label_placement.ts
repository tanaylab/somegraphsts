// Record the offsets of the labels of the random cases of the placement of point labels, as the current placement gives
// them, into the JSON file which the placement's tests compare with. The file is formatted by prettier afterwards (see
// `make label_placement_fixture`).
//
// Usage: node scripts/record_label_placement.ts <output.json>
import { writeFileSync } from "node:fs";

import { place_point_labels } from "../ts/src/render/label_placement.ts";
import { label_placement_case_inputs, LABEL_PLACEMENT_CASES } from "../ts/test/label_placement_cases.ts";

const [output_path] = process.argv.slice(2);
if (output_path === undefined) {
    throw new Error("usage: node scripts/record_label_placement.ts <output.json>");
}

const cases = LABEL_PLACEMENT_CASES.map((label_case) => {
    const [ax_per_label, ay_per_label] = place_point_labels(label_placement_case_inputs(label_case));
    return { ...label_case, ax_per_label, ay_per_label };
});
writeFileSync(output_path, `${JSON.stringify({ cases }, null, 4)}\n`);
