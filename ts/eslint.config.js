// The lint configuration: typescript-eslint's strict type-checked rules, and sorted imports.
import eslint from "@eslint/js";
import simpleImportSort from "eslint-plugin-simple-import-sort";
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
        plugins: { "simple-import-sort": simpleImportSort },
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
        },
    },
    // The schema checks are code which ajv generated.
    { ignores: ["eslint.config.js", "node_modules", "coverage", "**/check_schema.js"] },
);
