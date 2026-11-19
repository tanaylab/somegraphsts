# Tests of the generated R code: the golden file of the fixture schema (in scripts/test/golden/r), and that the file of
# the real schema (in dist/r) loads. testthat runs them in the directory of this file.
source(file.path("..", "golden", "r", "somegraphs_schema.R"))

# The completions R offers for a line of input (as a console or RStudio would), of the objects in the global
# environment.
completions <- function(line) {
    utils:::.assignLinebuffer(line)
    utils:::.assignEnd(nchar(line))
    utils:::.guessTokenFromLine()
    utils:::.completeToken()
    sort(utils:::.retrieveCompletions())
}

test_that("defaults", {
    configuration <- PointsGraphConfiguration()
    expect_identical(configuration$mode, "fast")
    expect_s3_class(configuration$shape, "Square")
    expect_identical(configuration$shape$side, 1)
    expect_s3_class(configuration$palette, "AutomaticColors")
    expect_identical(configuration$box, Box(x0 = 0, x1 = 5))
    expect_identical(configuration$size, Size(width = 400, height = 300))
    expect_true("width" %in% names(configuration))
    expect_null(configuration$width)
    expect_true(configuration$is_shown)
    expect_identical(configuration$title, "Points of \"$x\"")
    data <- PointsGraphData()
    expect_identical(data$xs, numeric(0))
    expect_null(data$sizes)
    expect_identical(data$labels, character(0))
    expect_identical(data$order, c(1L, 2L))
    expect_identical(data$matrix, list(c(1, 2.5)))
    expect_null(data$tree)
})

test_that("required fields", {
    expect_error(Size(width = 1), "\"height\" is missing")
    expect_identical(Size(width = 1, height = 2)$height, 2L)
    expect_error(NamedPalette(), "\"name\" is missing")
})

test_that("unions", {
    expect_s3_class(Square(), c("Square", "Polygon", "Shape", "SchemaStruct"), exact = TRUE)
    expect_s3_class(Circle(), c("Circle", "Shape", "SchemaStruct"), exact = TRUE)
    expect_s3_class(PointsGraphData(), "AbstractGraphData")
    expect_s3_class(Failed(message = "oops"), "Outcome")
    expect_false(exists("Shape"))
})

test_that("graphs", {
    graph <- PointsGraph()
    expect_s3_class(graph, "Graph")
    expect_s3_class(graph$data, "PointsGraphData")
    expect_identical(PointsGraph(configuration = PointsGraphConfiguration(title = "T"))$configuration$title, "T")
})

test_that("shorthands", {
    configuration <- PointsGraphConfiguration(palette = "Blues")
    expect_identical(configuration$palette, NamedPalette(name = "Blues"))
    configuration$palette <- c(A = "red", B = "blue")
    expect_identical(configuration$palette, CategoricalPalette(keys = c("A", "B"), colors = c("red", "blue")))
    configuration$palette <- list(C = "green")
    expect_identical(configuration$palette, CategoricalPalette(keys = "C", colors = "green"))
    configuration$shape <- 3
    expect_identical(configuration$shape, Circle(radius = 3))
    configuration$box <- c(2, 4)
    expect_identical(configuration$box, Box(x0 = 2, x1 = 4))
    configuration$size <- c(10, 20)
    expect_identical(configuration$size, Size(width = 10L, height = 20L))
    data <- PointsGraphData(selection = list(1, 2))
    expect_identical(data$selection, Box(x0 = 1, x1 = 2))
    graph <- PointsGraph()
    graph$configuration$palette <- "Reds"
    expect_identical(graph$configuration$palette, NamedPalette(name = "Reds"))
})

test_that("conversions", {
    expect_identical(Circle(radius = 2L)$radius, 2)
    expect_identical(Size(width = 400, height = 300)$width, 400L)
    data <- PointsGraphData(order = c(2, 1), labels = c("a", NA), xs = 1:2)
    expect_identical(data$order, c(2L, 1L))
    expect_identical(data$labels, c("a", NA))
    expect_identical(data$xs, c(1, 2))
    data$labels <- c(NA, NA)
    expect_identical(data$labels, c(NA_character_, NA_character_))
    data$names <- c(first = "a")
    expect_identical(data$names, "a")
    data$tree <- stats::hclust(stats::dist(c(0, 10, 1)))
    expect_s3_class(data$tree, "hclust")
})

test_that("a NULL keeps the field", {
    data <- PointsGraphData(selection = c(1, 2))
    data$selection <- NULL
    expect_true("selection" %in% names(data))
    expect_null(data$selection)
    data[["sizes"]] <- NULL
    expect_true("sizes" %in% names(data))
})

# Expect an expression to fail with exactly a message.
expect_failure_message <- function(expression, message) {
    testthat::expect_error(expression, paste0("^", gsub("([][{}()+*^$|\\\\?.])", "\\\\\\1", message), "$"))
}

test_that("type errors", {
    configuration <- PointsGraphConfiguration()
    expect_failure_message(
        configuration$title <- 1,
        "PointsGraphConfiguration$title: expected a string, got numeric: 1"
    )
    expect_failure_message(
        configuration$is_shown <- 1,
        "PointsGraphConfiguration$is_shown: expected a logical, got numeric: 1"
    )
    expect_failure_message(
        configuration$is_shown <- NA,
        "PointsGraphConfiguration$is_shown: expected a logical, got logical: NA"
    )
    expect_failure_message(
        configuration$width <- 1.5,
        "PointsGraphConfiguration$width: expected an integer, got numeric: 1.5"
    )
    expect_failure_message(
        configuration$mode <- "medium",
        "PointsGraphConfiguration$mode: expected one of \"fast\", \"slow\", got character: medium"
    )
    expect_failure_message(
        configuration$palette <- 5,
        "PointsGraphConfiguration$palette: expected a Palette (or one of its shorthands), got numeric: 5"
    )
    expect_failure_message(
        configuration$shape <- "round",
        "PointsGraphConfiguration$shape: expected a Shape (or one of its shorthands), got character: round"
    )
    expect_failure_message(
        configuration$box <- c(1, 2, 3),
        "PointsGraphConfiguration$box: expected a Box (or an unnamed vector of its 2 fields), got numeric of length 3"
    )
    expect_failure_message(
        configuration$palette <- c(A = 1),
        "CategoricalPalette$colors: expected a character vector, got numeric: 1"
    )
    expect_failure_message(configuration$titel <- "T", "PointsGraphConfiguration$titel: is not a field")
    expect_failure_message(configuration[["titel"]] <- "T", "PointsGraphConfiguration$titel: is not a field")
    expect_failure_message(configuration["title"] <- "T", "PointsGraphConfiguration: set one field at a time, with $")
    data <- PointsGraphData()
    expect_failure_message(
        data$order <- c(1, 0),
        "PointsGraphData$order[2]: expected a (1-based) index, got numeric: 0"
    )
    expect_failure_message(data$order <- "12", "PointsGraphData$order: expected a numeric vector, got character: 12")
    expect_failure_message(data$labels <- 1, "PointsGraphData$labels: expected a character vector, got numeric: 1")
    expect_failure_message(
        data$matrix <- list(c(1, NA)),
        "PointsGraphData$matrix[1, 2]: expected a number, got numeric: NA"
    )
    expect_failure_message(data$matrix <- c(1, 2), "PointsGraphData$matrix: expected a list, got numeric of length 2")
    expect_failure_message(data$xs <- TRUE, "PointsGraphData$xs: expected a numeric vector, got logical: TRUE")
    expect_failure_message(
        data$xs <- matrix(1:4, 2),
        "PointsGraphData$xs: expected a numeric vector, got matrix of length 4"
    )
    expect_failure_message(data$xs <- NULL, "PointsGraphData$xs: expected a numeric vector, got NULL")
    expect_failure_message(data$tree <- 1, "PointsGraphData$tree: expected a hclust, got numeric: 1")
})

test_that("value semantics", {
    graph <- PointsGraph()
    copy <- graph
    copy$configuration$title <- "Copy"
    expect_identical(graph$configuration$title, "Points of \"$x\"")
})

test_that("completion", {
    assign("completed_configuration", PointsGraphConfiguration(), envir = globalenv())
    on.exit(rm("completed_configuration", envir = globalenv()))
    expect_identical(
        completions("completed_configuration$"),
        sort(paste0("completed_configuration$", names(PointsGraphConfiguration())))
    )
    expect_identical(grep("=$", completions("PointsGraphConfiguration(pa"), value = TRUE), "palette=")
})

test_that("the real schema loads", {
    real <- new.env()
    sys.source(file.path("..", "..", "..", "dist", "r", "somegraphs_schema.R"), envir = real)
    expect_identical(real$PixelSize(width = 1, height = 2)$height, 2L)
})
