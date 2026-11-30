# Compile the cases of the generated module's workload when the package is precompiled, so that their first use in a
# session is fast.
using PrecompileTools

@compile_workload begin
    SomeGraphsSchema.Workloads.run_workload()
end
