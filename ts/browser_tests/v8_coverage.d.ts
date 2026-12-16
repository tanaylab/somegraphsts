// The part of `@bcoe/v8-coverage` (which c8 uses, and has no types) which coverage_lcov.ts uses.
declare module "@bcoe/v8-coverage" {
    import type { Profiler } from "node:inspector";

    /** The V8 coverage of a script. */
    interface ScriptCov {
        // eslint-disable-next-line @typescript-eslint/naming-convention -- V8's name.
        readonly scriptId: string;
        readonly url: string;
        readonly functions: Profiler.FunctionCoverage[];
    }

    const v8_coverage: {
        /**
         * Merge the coverages of one script, from several runs. The inputs may be changed.
         *
         * @param script_covs The coverages.
         * @returns The merged coverage, or `undefined` if there are none.
         */
        // eslint-disable-next-line @typescript-eslint/naming-convention -- the package's name.
        readonly mergeScriptCovs: (script_covs: readonly ScriptCov[]) => ScriptCov | undefined;
    };
    export default v8_coverage;
}
