# Lint R files with the repository's .lintr, and fail if there is any lint.
#
# Usage: Rscript scripts/lint_r.R <file.R> ...
paths <- commandArgs(trailingOnly = TRUE)
if (length(paths) == 0) {
    stop("usage: Rscript scripts/lint_r.R <file.R> ...", call. = FALSE)
}
n_lints <- 0
for (path in paths) {
    lints <- lintr::lint(path)
    if (length(lints) > 0) {
        print(lints)
        n_lints <- n_lints + length(lints)
    }
}
if (n_lints > 0) {
    stop(n_lints, " lints", call. = FALSE)
}
