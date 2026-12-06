// The parts of plotly.js's own modules which the renderer uses. They are CommonJS modules, without types of their own.

declare module "plotly.js/src/components/color/index.js" {
    /** Plotly's handling of colors. */
    const color: {
        /** Whether Plotly accepts a color specifier (a CSS color). */
        // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
        readonly isValid: (color: unknown) => boolean;
        /** The channels of a color which Plotly accepts: its red, green, blue and opacity, each from 0 to 1. */
        readonly parse: (color: string) => {
            readonly r: number;
            readonly g: number;
            readonly b: number;
            readonly alpha: number;
        };
        /** The opacity of a color, from 0 to 1. */
        readonly opacity: (color: string) => number;
        /** A color with another opacity (from 0 to 1), as Plotly writes it. */
        // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
        readonly addOpacity: (color: string, opacity: number) => string;
    };
    export default color;
}
