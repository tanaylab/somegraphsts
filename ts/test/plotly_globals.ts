// Plotly's modules expect the browser's `self`, which Node doesn't have. A test which loads them (e.g. through the
// validation of colors) imports this module first.
(globalThis as { self?: unknown }).self = globalThis;
