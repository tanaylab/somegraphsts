// The bundles hold this module in place of plotly.js's d3. The Makefile aliases `@plotly/d3` to it. In the bundles,
// only plotly.js's notifier imports d3, and it uses only `d3.select`. The notifier runs only when Plotly's
// `notifyOnLogging` is set, and the bundles never set it. So a call of `select` is an internal error.

/**
 * Throw, since d3 isn't bundled.
 *
 * @returns Never.
 */
export function select(): never {
    throw new Error("internal error: d3 is not bundled (reached through d3.select)");
}
