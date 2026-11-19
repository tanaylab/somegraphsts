# Run the R tests on the golden file of the fixture schema, and write the coverage of its lines as lcov, which
# scripts/untested_lines.ts checks. The tests run in their own directory, as testthat runs them. The first failing test
# fails the run.
#
# Usage: Rscript scripts/test_r.R <golden.R> <tests.R> <coverage.lcov>
arguments <- commandArgs(trailingOnly = TRUE)
if (length(arguments) != 3) {
    stop("usage: Rscript scripts/test_r.R <golden.R> <tests.R> <coverage.lcov>", call. = FALSE)
}
golden_path <- arguments[1]
golden <- normalizePath(golden_path, mustWork = TRUE)
tests <- normalizePath(arguments[2], mustWork = TRUE)
lcov <- file.path(getwd(), arguments[3])
library(testthat)

# The coverage of the golden file by the tests, which stop at the first failure.
measured_coverage <- function() {
    previous_reporter <- set_reporter(StopReporter$new())
    root <- setwd(dirname(tests))
    on.exit({
        setwd(root)
        set_reporter(previous_reporter)
    })
    covr::file_coverage(golden, tests)
}

coverage <- measured_coverage()
golden_lines <- covr::tally_coverage(coverage, by = "line")
golden_lines <- golden_lines[normalizePath(golden_lines$filename) == golden, ]
if (nrow(golden_lines) == 0) {
    stop("no coverage of ", golden_path, call. = FALSE)
}
writeLines(
    c(paste0("SF:", golden_path), paste0("DA:", golden_lines$line, ",", golden_lines$value), "end_of_record"),
    lcov
)
