// The lint configuration: typescript-eslint's strict type-checked rules, sorted imports, and the naming conventions.
import eslint from "@eslint/js";
import simple_import_sort from "eslint-plugin-simple-import-sort";
import tseslint from "typescript-eslint";

export default tseslint.config(
    eslint.configs.recommended,
    tseslint.configs.strictTypeChecked,
    {
        languageOptions: {
            // An explicit project (rather than the project service) also covers ../scripts, which has no tsconfig.
            parserOptions: {
                project: "./tsconfig.json",
                tsconfigRootDir: import.meta.dirname,
            },
        },
        plugins: { "simple-import-sort": simple_import_sort },
        rules: {
            "simple-import-sort/imports": "error",
            "simple-import-sort/exports": "error",
            // The test functions of node:test return promises, which the test runner awaits itself.
            "@typescript-eslint/no-floating-promises": [
                "error",
                {
                    allowForKnownSafeCalls: [
                        { from: "package", package: "node:test", name: ["describe", "it", "test"] },
                    ],
                },
            ],
            // Names are snake_case, constants may be UPPER_CASE, and types are PascalCase. The keys of object literals
            // aren't checked, since many are the options of external APIs. A declaration of an external name (e.g. a
            // property of an ajv error) disables the rule on its line, saying why.
            "@typescript-eslint/naming-convention": [
                "error",
                { selector: "default", format: ["snake_case"], leadingUnderscore: "allow" },
                { selector: "variable", modifiers: ["const"], format: ["snake_case", "UPPER_CASE"] },
                { selector: "typeLike", format: ["PascalCase"] },
                { selector: "objectLiteralProperty", format: null },
                { selector: ["typeProperty", "objectLiteralProperty"], modifiers: ["requiresQuotes"], format: null },
                { selector: "import", format: null },
            ],
        },
    },
    // The schema checks are code which ajv generated, the WOFF2 decoder is wawoff2's, and the SVG converter is
    // svg-to-pdfkit's. The consumer imports the packed package, which only its copy under ../build has, so the gate
    // type-checks it there instead.
    {
        ignores: [
            "eslint.config.js",
            "node_modules",
            "coverage",
            "**/check_schema.js",
            "src/generated/woff2_decoder.*",
            "src/generated/svg_to_pdfkit.*",
            "test/consumer",
        ],
    },
);
