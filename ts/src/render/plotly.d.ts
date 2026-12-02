// The parts of plotly.js's own modules which the renderer uses. They are CommonJS modules, without types of their own.

declare module "plotly.js/src/components/color/index.js" {
    /** Plotly's handling of colors. */
    const color: {
        /** Whether Plotly accepts a color specifier (a CSS color). */
        // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
        readonly isValid: (color: unknown) => boolean;
    };
    export default color;
}
