# Tests of the generated R code: the golden file of the fixture schema (in scripts/test/golden/r), and the file of the
# real schema (in dist/r) on its canonical wire cases. scripts/test_r.R runs them in the directory of this file, after
# it sources the golden file (so it can measure its coverage).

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
    expect_identical(data$xs, c(0L, 1L))
    expect_null(data$sizes)
    expect_null(data$labels)
    expect_identical(data$order, c(1L, 2L))
    expect_identical(data$matrix, matrix(c(1, 2.5), nrow = 1))
    expect_null(data$marks)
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
    configuration$palette <- c(D = "pink")
    expect_identical(configuration$palette, CategoricalPalette(keys = "D", colors = "pink"))
    configuration$palette <- ContinuousPalette(values = c(0, 1.5), colors = c("white", "red"))
    expect_s3_class(configuration$palette, "ContinuousPalette")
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
    expect_identical(data$xs, 1:2)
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

test_that("factors", {
    data <- PointsGraphData(names = factor(c("b", "a", "b")))
    expect_identical(data$names, c("b", "a", "b"))
    data$labels <- factor(c("a", NA))
    expect_identical(data$labels, c("a", NA))
    expect_failure_message(
        data$names <- factor(c("a", NA)),
        "PointsGraphData$names[2]: expected a string, got character: NA"
    )
    data$marks <- matrix(factor(c("a", "b")), nrow = 1)
    expect_identical(data$marks, matrix(c("a", "b"), nrow = 1))
    expect_identical(.check_enums(c("a", "b"), FALSE)(factor("b"), "path"), "b")
    expect_failure_message(
        .check_enums(c("a", "b"), FALSE)(factor("c"), "path"),
        "path[1]: expected one of \"a\", \"b\", got character: c"
    )
    grid <- factor(c("a", "b", "c", "a"))
    dim(grid) <- c(2, 2)
    dimnames(grid) <- list(c("r1", "r2"), c("c1", "c2"))
    data$marks <- grid
    expect_identical(data$marks, matrix(c("a", "b", "c", "a"), nrow = 2))
    grid[2, 1] <- NA
    expect_failure_message(data$marks <- grid, "PointsGraphData$marks[2, 1]: expected a string, got character: NA")
    configuration <- PointsGraphConfiguration(title = factor("T"), mode = factor("slow"))
    expect_identical(configuration$title, "T")
    expect_identical(configuration$mode, "slow")
    expect_failure_message(
        configuration$mode <- factor("medium"),
        "PointsGraphConfiguration$mode: expected one of \"fast\", \"slow\", got character: medium"
    )
    expect_failure_message(
        configuration$title <- factor(NA),
        "PointsGraphConfiguration$title: expected a string, got character: NA"
    )
    configuration$palette <- factor("Viridis")
    expect_s3_class(configuration$palette, "NamedPalette")
    expect_identical(configuration$palette$name, "Viridis")
    configuration$palette <- factor(c(A = "red"))
    expect_s3_class(configuration$palette, "CategoricalPalette")
    expect_identical(configuration$palette$keys, "A")
    expect_identical(configuration$palette$colors, "red")
    expect_failure_message(
        configuration$palette <- factor(NA),
        "PointsGraphConfiguration$palette: expected a Palette (or one of its shorthands), got character: NA"
    )
    expect_identical(.check_maybe(.check_str)(factor("x"), "path"), "x")
    expect_failure_message(.check_maybe(.check_str)(factor(NA), "path"), "path: expected a string, got character: NA")
    wire <- to_wire(PointsGraphData(names = factor(c("x", "y"))))
    back <- from_wire("PointsGraphData", wire$json, wire$buffers)
    expect_identical(as.vector(back$names), c("x", "y"))
})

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
        data$matrix <- matrix(c(1, NA), nrow = 1),
        "PointsGraphData$matrix[1, 2]: expected a number, got numeric: NA"
    )
    expect_failure_message(
        data$matrix <- c(1, 2),
        "PointsGraphData$matrix: expected a numeric matrix, got numeric of length 2"
    )
    expect_failure_message(data$marks <- matrix(1), "PointsGraphData$marks: expected a character matrix, got matrix: 1")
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

# Completion sees the global environment, as in a session where the code is loaded (here it may be sourced elsewhere).
test_that("completion", {
    assign("completed_configuration", PointsGraphConfiguration(), envir = globalenv())
    assign("PointsGraphConfiguration", PointsGraphConfiguration, envir = globalenv())
    on.exit(rm("completed_configuration", "PointsGraphConfiguration", envir = globalenv()))
    expect_identical(
        completions("completed_configuration$"),
        sort(paste0("completed_configuration$", names(PointsGraphConfiguration())))
    )
    expect_identical(grep("=$", completions("PointsGraphConfiguration(pa"), value = TRUE), "palette=")
})

# Send a value through the wire (as JSON text and raw buffers) and back. lintr can't see the functions `source` defines.
# nolint start: object_usage_linter.
round_trip <- function(type_name, value) {
    wire <- to_wire(value)
    from_wire(type_name, wire$json, wire$buffers)
}
# nolint end

# Parse JSON text into lists, as the tests inspect and modify them.
parsed <- function(json) {
    jsonlite::fromJSON(json, simplifyVector = FALSE)
}

test_that("wire inline arrays", {
    json <- parsed(to_wire(PointsGraphData())$json)
    json$value$xs <- list(1, 2.5)
    json$value$counts <- list(3)
    json$value$order <- list(1, 0)
    json$value$matrix <- list(list(1, 2), list(3, 4))
    json$buffers <- list()
    text <- as.character(jsonlite::toJSON(json, auto_unbox = TRUE, null = "null", digits = I(17)))
    data <- from_wire("PointsGraphData", text)
    expect_identical(data$xs, c(1, 2.5))
    expect_identical(data$counts, 3L)
    expect_identical(data$order, c(2L, 1L))
    expect_identical(data$matrix, matrix(c(1L, 2L, 3L, 4L), nrow = 2, byrow = TRUE))
    json$value$xs <- list(1, -2^31)
    json$value$matrix <- list(list(1, 2), list(3, 4.5))
    text <- as.character(jsonlite::toJSON(json, auto_unbox = TRUE, null = "null", digits = I(17)))
    data <- from_wire("PointsGraphData", text)
    expect_identical(data$xs, structure(c(1, -2^31), somegraphs_dtype = "int32"))
    expect_identical(data$matrix, matrix(c(1, 2, 3, 4.5), nrow = 2, byrow = TRUE))
})

test_that("wire tree", {
    tree <- stats::hclust(stats::dist(c(0, 10, 1)), method = "average")
    data <- PointsGraphData(tree = tree)
    json <- parsed(to_wire(data)$json)$value
    expect_identical(length(json$tree$lefts), 2L)
    expect_identical(json$tree$sizes, list(2L, 3L))
    expect_identical(json$tree$linkage, "average")
    back <- round_trip("PointsGraphData", data)$tree
    expect_identical(back$merge, tree$merge)
    expect_identical(back$height, tree$height)
    expect_identical(back$order, tree$order)
    expect_identical(back$method, tree$method)
    leaf <- structure(
        list(merge = matrix(integer(0), ncol = 2), height = numeric(0), order = 1L, method = "ward"),
        class = "hclust"
    )
    expect_identical(round_trip("PointsGraphData", PointsGraphData(tree = leaf))$tree$order, 1L)
})

# A `PointsGraphData` read from the wire, whose `field` is a buffer of some `dtype` holding some bytes, described as
# 4-byte elements.
# nolint start: object_usage_linter.
read_buffer_field <- function(field, dtype, bytes, base = 0) {
    wire <- to_wire(do.call(PointsGraphData, stats::setNames(list(1L), field)))
    json <- parsed(wire$json)
    index <- json$value[[field]][["$buffer"]]
    json$value[[field]]$base <- if (base == 1) 1L else NULL
    json$buffers[[index + 1]] <- list(dtype = dtype, length = length(bytes) / 4)
    wire$buffers[[index + 1]] <- as.raw(bytes)
    text <- as.character(jsonlite::toJSON(json, auto_unbox = TRUE, null = "null", digits = I(17)))
    from_wire("PointsGraphData", text, wire$buffers)
}
# nolint end

test_that("wire dtypes", {
    data <- PointsGraphData(
        xs = structure(c(-1, 300), somegraphs_dtype = "int16"),
        counts = structure(c(1, 2^32 - 1), somegraphs_dtype = "uint32")
    )
    wire <- to_wire(data)
    expect_identical(parsed(wire$json)$buffers[[1]], list(dtype = "int16", length = 2L))
    expect_identical(wire$buffers[[1]], as.raw(c(0xff, 0xff, 0x2c, 0x01)))
    back <- round_trip("PointsGraphData", data)
    expect_identical(back$xs, structure(c(-1L, 300L), somegraphs_dtype = "int16"))
    expect_identical(back$counts, structure(c(1, 2^32 - 1), somegraphs_dtype = "uint32"))
    floats <- round_trip("PointsGraphData", PointsGraphData(xs = c(1.5, 2)))$xs
    expect_identical(floats, structure(c(1.5, 2), somegraphs_dtype = "float32"))
    integers <- round_trip("PointsGraphData", PointsGraphData(xs = 1:2))$xs
    expect_identical(integers, structure(1:2, somegraphs_dtype = "int32"))
    least <- read_buffer_field("counts", "int32", c(0, 0, 0, 0x80))
    expect_identical(least$counts, structure(-2^31, somegraphs_dtype = "int32"))
    widest <- read_buffer_field("order", "int32", c(0xff, 0xff, 0xff, 0x7f, 0, 0, 0, 0))
    expect_identical(widest$order, structure(c(2^31, 1), somegraphs_dtype = "int32"))
    wire <- to_wire(widest)
    expect_identical(parsed(wire$json)$value$order, list(`$buffer` = 2L))
    expect_identical(wire$buffers[[3]], as.raw(c(0xff, 0xff, 0xff, 0x7f, 0, 0, 0, 0)))
    for (dtype in c("int64", "uint64")) {
        expect_failure_message(
            read_buffer_field("order", dtype, c(5, 0, 0, 0, 0, 0, 0, 0)),
            paste0("value: the buffer 2 has an unknown dtype: \"", dtype, "\"")
        )
    }
    based <- read_buffer_field("order", "int32", c(0xff, 0xff, 0xff, 0x7f, 1, 0, 0, 0), base = 1)
    expect_identical(based$order, structure(c(.Machine$integer.max, 1L), somegraphs_dtype = "int32"))
})

test_that("wire shared buffers", {
    data <- PointsGraphData(xs = c(0.5, 2), sizes = c(0.5, 2), counts = c(2L, 1L), order = c(2L, 1L))
    wire <- to_wire(data)
    json <- parsed(wire$json)
    expect_identical(length(wire$buffers), 3L)
    expect_identical(json$value$xs, json$value$sizes)
    expect_identical(json$value$counts, list(`$buffer` = 1L))
    expect_identical(json$value$order, list(`$buffer` = 1L, base = 1L))
    back <- round_trip("PointsGraphData", data)
    expect_identical(back$sizes, back$xs)
    expect_identical(back$order, structure(c(2L, 1L), somegraphs_dtype = "int32"))
})

test_that("wire matrices", {
    data <- PointsGraphData(matrix = matrix(c(1, 2, 3, 4, 5, 6), nrow = 2), marks = matrix(c("a", "b"), nrow = 1))
    wire <- to_wire(data)
    json <- parsed(wire$json)
    index <- json$value$matrix[["$buffer"]] + 1
    expect_identical(json$buffers[[index]], list(dtype = "float32", rows = 2L, columns = 3L, layout = "column_major"))
    expect_identical(wire$buffers[[index]], writeBin(c(1, 2, 3, 4, 5, 6), raw(), size = 4, endian = "little"))
    back <- round_trip("PointsGraphData", data)
    expect_identical(back$matrix, structure(matrix(c(1, 2, 3, 4, 5, 6), nrow = 2), somegraphs_dtype = "float32"))
    expect_identical(back$marks, structure(matrix(c("a", "b"), nrow = 1), somegraphs_dtype = "string"))
    json <- parsed(to_wire(PointsGraphData(xs = c(1, 2.5)))$json)$value
    expect_false(identical(json$xs, json$matrix))
})

test_that("wire numbers or strings", {
    data <- PointsGraphData(hovers = c(1.5, 2), cell_hovers = matrix(c("a", "b", "c", "d"), nrow = 2))
    wire <- to_wire(data)
    json <- parsed(wire$json)
    expect_identical(json$buffers[[json$value$hovers[["$buffer"]] + 1]], list(dtype = "float32", length = 2L))
    expect_identical(
        json$buffers[[json$value$cell_hovers[["$buffer"]] + 1]],
        list(dtype = "string", rows = 2L, columns = 2L, layout = "column_major")
    )
    back <- round_trip("PointsGraphData", data)
    expect_identical(back$hovers, structure(c(1.5, 2), somegraphs_dtype = "float32"))
    expect_identical(
        back$cell_hovers,
        structure(matrix(c("a", "b", "c", "d"), nrow = 2), somegraphs_dtype = "string")
    )
    grid <- factor(c("x", "y", "x", "z"))
    dim(grid) <- c(2, 2)
    data <- PointsGraphData(
        hovers = factor(c("x", "y", "x")),
        cell_hovers = structure(matrix(c(1, 2, 3, 4), nrow = 2), somegraphs_dtype = "int16")
    )
    expect_identical(data$hovers, c("x", "y", "x"))
    back <- round_trip("PointsGraphData", data)
    expect_identical(back$hovers, structure(c("x", "y", "x"), somegraphs_dtype = "string"))
    expect_identical(back$cell_hovers, structure(matrix(c(1L, 2L, 3L, 4L), nrow = 2), somegraphs_dtype = "int16"))
    data$hovers <- 1:3
    data$cell_hovers <- grid
    expect_identical(data$cell_hovers, matrix(c("x", "y", "x", "z"), nrow = 2))
    back <- round_trip("PointsGraphData", data)
    expect_identical(back$hovers, structure(1:3, somegraphs_dtype = "int32"))
    expect_identical(back$cell_hovers, structure(matrix(c("x", "y", "x", "z"), nrow = 2), somegraphs_dtype = "string"))
    expect_failure_message(
        data$hovers <- c(1, NA),
        "PointsGraphData$hovers[2]: expected a number, got numeric: NA"
    )
    expect_failure_message(
        data$hovers <- c("a", NA),
        "PointsGraphData$hovers[2]: expected a string, got character: NA"
    )
    expect_failure_message(
        data$hovers <- TRUE,
        "PointsGraphData$hovers: expected a numeric vector, got logical: TRUE"
    )
    expect_failure_message(
        data$cell_hovers <- matrix(c("a", NA), nrow = 1),
        "PointsGraphData$cell_hovers[1, 2]: expected a string, got character: NA"
    )
    expect_failure_message(
        data$hovers <- structure("a", somegraphs_dtype = "float32"),
        "PointsGraphData$hovers: expected a \"somegraphs_dtype\" attribute of one of string, got character: float32"
    )
    expect_failure_message(to_wire(PointsGraphData(hovers = c(1, NaN))), "value$hovers[2]: is not finite: NaN")
    expect_failure_message(
        to_wire(PointsGraphData(cell_hovers = matrix(c(1, Inf), nrow = 1))),
        "value$cell_hovers[1, 2]: is not finite: Inf"
    )
})

# A `PointsGraphData` read from the wire, whose `field` has some inline JSON `value`.
# nolint start: object_usage_linter.
read_inline_field <- function(field, value) {
    json <- parsed(to_wire(PointsGraphData())$json)
    json$value[[field]] <- value
    text <- as.character(jsonlite::toJSON(json, auto_unbox = TRUE, null = "null", digits = I(17)))
    from_wire("PointsGraphData", text, to_wire(PointsGraphData())$buffers)
}
# nolint end

test_that("wire inline numbers or strings", {
    expect_identical(read_inline_field("hovers", list(1, 2.5))$hovers, c(1, 2.5))
    expect_identical(read_inline_field("hovers", list("a", "b"))$hovers, c("a", "b"))
    expect_identical(
        read_inline_field("cell_hovers", list(list("a", "b"), list("c", "d")))$cell_hovers,
        matrix(c("a", "b", "c", "d"), nrow = 2, byrow = TRUE)
    )
    expect_failure_message(read_inline_field("hovers", "a"), "value$hovers: expected an array")
    expect_failure_message(read_inline_field("hovers", list()), "value$hovers: is empty")
    expect_failure_message(read_inline_field("hovers", list(1, TRUE)), "value$hovers[2]: expected a number or a string")
    expect_failure_message(read_inline_field("hovers", list("a", 1)), "value$hovers[2]: expected a string")
    expect_failure_message(
        read_inline_field("cell_hovers", list(list(TRUE))),
        "value$cell_hovers[1, 1]: expected a number or a string"
    )
    expect_failure_message(read_inline_field("cell_hovers", list("a")), "value$cell_hovers[1]: expected an array")
})

test_that("lists of unions and their array shorthands", {
    data <- PointsGraphData(hover_lines = list(c("a", "b"), HoverValues(values = c(1, 2), title = "T"), "c"))
    expect_identical(data$hover_lines[[1]], HoverTexts(texts = c("a", "b")))
    expect_s3_class(data$hover_lines[[2]], "HoverValues")
    expect_identical(data$hover_lines[[3]], HoverTexts(texts = "c"))
    data$hover_lines <- list(factor(c("x", "y")), c(first = "z"))
    expect_identical(data$hover_lines, list(HoverTexts(texts = c("x", "y")), HoverTexts(texts = "z")))
    data$matrix_hover_lines <- list(matrix(c("a", "b"), nrow = 1), MatrixHoverValues(values = matrix(1:2, nrow = 1)))
    expect_identical(data$matrix_hover_lines[[1]], MatrixHoverTexts(texts = matrix(c("a", "b"), nrow = 1)))
    expect_s3_class(data$matrix_hover_lines[[2]], "MatrixHoverValues")
    grid <- factor(c("a", "b"))
    dim(grid) <- c(1, 2)
    data$matrix_hover_lines <- list(grid)
    expect_identical(data$matrix_hover_lines, list(MatrixHoverTexts(texts = matrix(c("a", "b"), nrow = 1))))
    back <- round_trip("PointsGraphData", data)
    expect_identical(back$hover_lines[[1]]$texts, structure(c("x", "y"), somegraphs_dtype = "string"))
    expect_identical(
        back$matrix_hover_lines[[1]]$texts,
        structure(matrix(c("a", "b"), nrow = 1), somegraphs_dtype = "string")
    )
    expect_failure_message(
        data$hover_lines <- list(c("a", NA)),
        "HoverTexts$texts[2]: expected a string, got character: NA"
    )
    expect_failure_message(
        data$hover_lines <- list(c(NA, NA)),
        "HoverTexts$texts[1]: expected a string, got logical: NA"
    )
    expect_failure_message(
        data$hover_lines <- list("a", 1),
        "PointsGraphData$hover_lines[2]: expected a HoverLine (or one of its shorthands), got numeric: 1"
    )
    expect_failure_message(
        data$hover_lines <- list(list("a")),
        "PointsGraphData$hover_lines[1]: expected a HoverLine (or one of its shorthands), got list of length 1"
    )
    expect_failure_message(
        data$hover_lines <- list(matrix(c("a", "b"), nrow = 1)),
        "PointsGraphData$hover_lines[1]: expected a HoverLine (or one of its shorthands), got matrix of length 2"
    )
    expect_failure_message(
        data$matrix_hover_lines <- list(c("a", "b")),
        paste0(
            "PointsGraphData$matrix_hover_lines[1]: expected a MatrixHoverLine (or one of its shorthands), ",
            "got character of length 2"
        )
    )
    expect_failure_message(
        data$matrix_hover_lines <- list(matrix(1)),
        "PointsGraphData$matrix_hover_lines[1]: expected a MatrixHoverLine (or one of its shorthands), got matrix: 1"
    )
    expect_failure_message(
        data$hover_lines <- c("a", "b"),
        "PointsGraphData$hover_lines: expected a list, got character of length 2"
    )
})

test_that("nested unions", {
    configuration <- PointsGraphConfiguration()
    expect_identical(configuration$hover_format, NumberFormat())
    configuration$hover_format <- LogFormat(format = PercentFormat(digits = 1))
    expect_s3_class(configuration$hover_format, c("LogFormat", "HoverFormat", "SchemaStruct"), exact = TRUE)
    expect_s3_class(
        configuration$hover_format$format,
        c("PercentFormat", "BaseHoverFormat", "HoverFormat", "SchemaStruct"),
        exact = TRUE
    )
    expect_identical(configuration$hover_format$log_base, 10)
    expect_identical(round_trip("PointsGraphConfiguration", configuration)$hover_format, configuration$hover_format)
    expect_error(LogFormat(), "\"format\" is missing")
    expect_failure_message(
        LogFormat(format = LogFormat(format = NumberFormat())),
        "LogFormat$format: expected a BaseHoverFormat (or one of its shorthands), got LogFormat of length 2"
    )
})

test_that("wire empty arrays", {
    expect_failure_message(to_wire(PointsGraphData(xs = numeric(0))), "value$xs: is empty")
    expect_failure_message(to_wire(PointsGraphData(order = integer(0))), "value$order: is empty")
    expect_failure_message(to_wire(PointsGraphData(labels = character(0))), "value$labels: is empty")
    expect_failure_message(to_wire(PointsGraphData(matrix = matrix(numeric(0), 0, 3))), "value$matrix: is empty")
})

test_that("wire dtype failures", {
    data <- PointsGraphData()
    expect_failure_message(
        data$xs <- structure(1, somegraphs_dtype = "string"),
        paste0(
            "PointsGraphData$xs: expected a \"somegraphs_dtype\" attribute of one of float32, float64, int8, int16, ",
            "int32, uint8, uint16, uint32, got character: string"
        )
    )
    expect_failure_message(
        data$counts <- structure(1, somegraphs_dtype = "int64"),
        paste0(
            "PointsGraphData$counts: expected a \"somegraphs_dtype\" attribute of one of int8, int16, int32, uint8, ",
            "uint16, uint32, got character: int64"
        )
    )
    expect_failure_message(
        data$mask <- structure(TRUE, somegraphs_dtype = "int8"),
        "PointsGraphData$mask: expected a \"somegraphs_dtype\" attribute of one of bool, got character: int8"
    )
    expect_failure_message(
        to_wire(PointsGraphData(xs = structure(c(1, 1.5), somegraphs_dtype = "int8"))),
        "value$xs[2]: does not fit in an int8"
    )
    expect_failure_message(
        to_wire(PointsGraphData(counts = structure(c(1, 2^8), somegraphs_dtype = "uint8"))),
        "value$counts[2]: does not fit in a uint8"
    )
    expect_failure_message(to_wire(PointsGraphData(xs = 1e39)), "value$xs[1]: does not fit in a float32")
})

# A tree from its merges and order.
bad_tree <- function(merge, order) {
    structure(
        list(merge = matrix(merge, ncol = 2), height = rep(1, length(merge) / 2), order = order, method = "ward"),
        class = "hclust"
    )
}

test_that("wire failures to write", {
    expect_failure_message(to_wire(Box(x0 = Inf)), "value$x0: is not finite: Inf")
    expect_failure_message(
        to_wire(PointsGraphData(tree = bad_tree(c(-1L, -1L), 1:2))),
        "value$tree: expected merge 1 to join two earlier nodes which no other merge joins"
    )
    expect_failure_message(
        to_wire(PointsGraphData(tree = bad_tree(c(-1L, 0L), 1:2))),
        "value$tree: expected merge 1 to join two earlier nodes which no other merge joins"
    )
    expect_failure_message(
        to_wire(PointsGraphData(tree = bad_tree(c(-1L, -2L), c(1L, 1L)))),
        "value$tree$order: expected a permutation of the leaves"
    )
    expect_failure_message(
        to_wire(PointsGraphData(tree = bad_tree(c(-1L, -2L), c(2L, 1L)))),
        "value$tree$order: expected the left-first order of the merges, with leaf 1 at position 1"
    )
    infinite <- bad_tree(c(-1L, -2L), 1:2)
    infinite$height <- Inf
    expect_failure_message(to_wire(PointsGraphData(tree = infinite)), "value$tree$height[1]: is not finite: Inf")
    infinite$height <- NA_real_
    expect_failure_message(to_wire(PointsGraphData(tree = infinite)), "value$tree$height[1]: is not finite: NA")
    expect_failure_message(to_wire(PointsGraphData(xs = c(0, Inf))), "value$xs[2]: is not finite: Inf")
    wide <- structure(c(-Inf, 1), somegraphs_dtype = "float64")
    expect_failure_message(to_wire(PointsGraphData(xs = wide)), "value$xs[1]: is not finite: -Inf")
    expect_failure_message(
        to_wire(PointsGraphData(matrix = matrix(c(1, 1, -Inf, 1), nrow = 2))),
        "value$matrix[1, 2]: is not finite: -Inf"
    )
    expect_failure_message(
        to_wire(PointsGraphData(matrix = t(matrix(c(1, 1, Inf, 1), nrow = 2)))),
        "value$matrix[2, 1]: is not finite: Inf"
    )
    expect_failure_message(to_wire(Box(x0 = NaN)), "value$x0: is not finite: NaN")
    expect_failure_message(to_wire(PointsGraphData(xs = c(0, NaN))), "value$xs[2]: is not finite: NaN")
    expect_failure_message(
        to_wire(PointsGraphData(matrix = matrix(c(1, NaN, 1, 1), nrow = 2))),
        "value$matrix[2, 1]: is not finite: NaN"
    )
    expect_failure_message(PointsGraphData(xs = c(0, NA)), "PointsGraphData$xs[2]: expected a number, got numeric: NA")
    # The checks of the fields reject an NA in a vector of numbers which isn't nullable before writing it.
    expect_failure_message(.write_buffer(matrix(c(1, NA), nrow = 1), NULL, "path"), "path[1, 2]: is not finite: NA")
    expect_failure_message(.write_numbers(c(1, NA, NaN), NULL, "path"), "path[3]: is not finite: NaN")
    expect_identical(.write_numbers(c(1, NA), NULL, "path"), I(c(1, NA)))
    data <- PointsGraphData()
    bypassed <- structure(within(unclass(data), order <- 0L), class = class(data))
    expect_failure_message(to_wire(bypassed), "value$order[1]: expected a (1-based) index, got integer: 0")
    expect_failure_message(to_wire(5), "value: expected a struct of the schema, got numeric: 5")
})

# The failures to read which only R's API has.
test_that("wire failures to read", {
    expect_failure_message(
        from_wire("Nope", "{}"),
        "from_wire: expected the name of a type of the schema, got character: Nope"
    )
    expect_failure_message(
        from_wire("Box", "{}", list(1)),
        "from_wire: expected a list of raw vectors, got list of length 1"
    )
    expect_failure_message(from_wire("Box", 5), "from_wire: expected JSON text, got numeric: 5")
    expect_failure_message(
        from_wire("Box", "{\"version\": \"1.0\", \"buffers\": [5], \"value\": {}}", list(raw(0))),
        "value: the buffer 0 isn't described as {dtype, length} or {dtype, rows, columns, layout}"
    )
})

# The canonical wire cases of every language.
round_trip_directory <- file.path("..", "round_trip")

# A canonical case (or the list of the invalid cases), from its file.
read_case <- function(name, directory = round_trip_directory) {
    parsed(paste(readLines(file.path(directory, name), warn = FALSE), collapse = "\n"))
}

# The little-endian bytes of a whole number, in two's complement of a size (in bytes).
integer_bytes <- function(value, size) {
    is_negative <- value < 0
    magnitude <- if (is_negative) -value - 1 else value
    bytes <- integer(size)
    for (index in seq_len(size)) {
        bytes[[index]] <- magnitude %% 256
        magnitude <- magnitude %/% 256
    }
    as.raw(if (is_negative) 255 - bytes else bytes)
}

# The bytes of the values of a buffer of a dtype.
dtype_bytes <- function(values, dtype) {
    sizes <- c(int8 = 1, int16 = 2, int32 = 4, uint8 = 1, uint16 = 2, uint32 = 4)
    if (dtype == "string") {
        as.raw(unlist(lapply(values, function(text) c(as.integer(charToRaw(enc2utf8(text))), 0L))))
    } else if (dtype == "bool") {
        as.raw(as.integer(unlist(values)))
    } else if (dtype %in% c("float32", "float64")) {
        writeBin(as.double(unlist(values)), raw(), size = if (dtype == "float32") 4 else 8, endian = "little")
    } else {
        as.raw(unlist(lapply(values, integer_bytes, size = sizes[[dtype]])))
    }
}

# The bytes of the buffers of a canonical case: each is the encoding of its `values`, or else its `bytes`.
case_buffers <- function(buffers) {
    lapply(buffers, function(buffer) {
        if (is.null(buffer$bytes)) dtype_bytes(buffer$values, buffer$dtype) else as.raw(unlist(buffer$bytes))
    })
}

# The descriptions of the buffers of a canonical case: the dtype of each, and the shape of a matrix, or else the length
# of a vector, which is the number of its values unless it's given.
case_descriptions <- function(buffers) {
    lapply(buffers, function(buffer) {
        if (is.null(buffer$rows)) {
            list(dtype = buffer$dtype, length = if (is.null(buffer$length)) length(buffer$values) else buffer$length)
        } else {
            list(dtype = buffer$dtype, rows = buffer$rows, columns = buffer$columns, layout = buffer$layout)
        }
    })
}

# JSON text of a message of a parsed canonical value, with the descriptions of its buffers.
case_json <- function(value, descriptions, version = "1.0") {
    message <- list(version = version, buffers = descriptions, value = value)
    as.character(jsonlite::toJSON(message, auto_unbox = TRUE, null = "null", digits = I(17)))
}

# A parsed wire value whose buffer references are replaced by their dtype and their values (as 0-based indices, for a
# reference with a base, and as a list of rows, for a matrix), so values written with other bases or other layouts,
# or sharing other buffers, compare equal.
# nolint start: object_usage_linter.
resolved <- function(value, descriptions, buffers) {
    if (!is.list(value)) {
        return(value)
    }
    if (!("$buffer" %in% names(value))) {
        return(lapply(value, resolved, descriptions = descriptions, buffers = buffers))
    }
    index <- value[["$buffer"]]
    description <- descriptions[[index + 1]]
    bytes <- buffers[[index + 1]]
    n_values <- if (is.null(description$layout)) description$length else description$rows * description$columns
    values <- if (description$dtype == "string") {
        .read_strings(bytes, n_values, index, "value")
    } else {
        as.double(.read_fixed(bytes, description$dtype, n_values, index, "value"))
    }
    if (!is.null(description$layout)) {
        rows <- matrix(values, description$rows, description$columns, byrow = description$layout == "row_major")
        return(list(dtype = description$dtype, rows = lapply(seq_len(nrow(rows)), function(row) rows[row, ])))
    }
    is_one_based <- identical(value$base, 1L)
    list(dtype = description$dtype, values = if (is_one_based) values - 1 else values)
}
# nolint end

# Expect the wire form of a value to resolve to the `expected` value (see `resolved`).
expect_wire <- function(wire, expected, name) {
    json <- parsed(wire$json)
    testthat::expect_identical(json$version, "1.0", info = name)
    testthat::expect_equal(resolved(json$value, json$buffers, wire$buffers), expected, tolerance = 0, info = name)
}

# The valid cases, which every language reads and writes back as the same values (or as the case's `written`).
test_that("round trip", {
    names <- sort(setdiff(list.files(round_trip_directory, pattern = "\\.json$"), "invalid.json"))
    for (name in names) {
        case <- read_case(name)
        buffers <- case_buffers(case[["buffers"]])
        descriptions <- case_descriptions(case[["buffers"]])
        written <- if (is.null(case$written)) case else case$written
        expected <- resolved(written$value, case_descriptions(written[["buffers"]]), case_buffers(written[["buffers"]]))
        expect_wire(to_wire(from_wire(case$type, case_json(case$value, descriptions), buffers)), expected, name)
        if (isTRUE(case$is_default)) {
            default <- to_wire(do.call(get(case$type, mode = "function"), list()))
            expect_wire(default, resolved(case$value, descriptions, buffers), name)
        }
    }
})

test_that("wire row-major matrices", {
    case <- read_case("matrix_row_major.json")
    json <- case_json(case$value, case_descriptions(case[["buffers"]]))
    read <- from_wire(case$type, json, case_buffers(case[["buffers"]]))
    expected <- matrix(c(1, 2, 3, 4, 5, 6.5), nrow = 2, byrow = TRUE)
    expect_identical(read$matrix, structure(expected, somegraphs_dtype = "float64"))
    expected <- matrix(c("a", "b", "c", ""), nrow = 2, byrow = TRUE)
    expect_identical(read$marks, structure(expected, somegraphs_dtype = "string"))
})

# A path of a canonical case (keys, and 0-based indices) as R writes it, starting with `value`.
r_path <- function(path) {
    text <- "value"
    for (part in path) {
        if (is.character(part)) {
            text <- paste0(text, "$", part)
        } else if (endsWith(text, "]")) {
            text <- paste0(substr(text, 1, nchar(text) - 1), ", ", part + 1, "]")
        } else {
            text <- paste0(text, "[", part + 1, "]")
        }
    }
    text
}

# A parsed JSON value with the value at a path set (or removed, if `is_removed`).
patched <- function(value, path, new_value, is_removed) {
    key <- path[[1]]
    if (length(path) > 1) {
        value[[key]] <- patched(value[[key]], path[-1], new_value, is_removed)
    } else if (is_removed) {
        value[[key]] <- NULL
    } else {
        value[key] <- list(new_value)
    }
    value
}

# The invalid cases, which every language fails to read with the same message, at the same path.
test_that("invalid", {
    for (case in read_case("invalid.json")) {
        if (is.null(case$base)) {
            type_name <- case$type
            value <- case$value
            entries <- list()
        } else {
            base <- read_case(case$base)
            type_name <- base$type
            value <- base$value
            entries <- base[["buffers"]]
        }
        for (patch in case$patches) {
            is_removed <- is.null(patch$set)
            value <- patched(value, if (is_removed) patch$remove else patch$set, patch$to, is_removed)
        }
        if (!is.null(case[["buffers"]])) {
            entries <- case[["buffers"]]
        }
        buffers <- case_buffers(entries)
        descriptions <- if (is.null(case[["descriptions"]])) case_descriptions(entries) else case[["descriptions"]]
        json <- if (is.null(case[["message"]])) {
            case_json(value, descriptions, if (is.null(case$version)) "1.0" else case$version)
        } else {
            as.character(jsonlite::toJSON(case[["message"]], auto_unbox = TRUE, null = "null", digits = I(17)))
        }
        message <- case$error$message
        for (index in regmatches(message, gregexpr("\\{[0-9]+\\}", message))[[1]]) {
            message <- sub(index, as.integer(gsub("[{}]", "", index)) + 1, message, fixed = TRUE)
        }
        expect_failure_message(
            from_wire(type_name, json, buffers),
            paste0(r_path(case$error$path), ": ", message)
        )
    }
})

test_that("more failures", {
    expect_s3_class(Triangle(), c("Triangle", "Polygon", "Shape", "SchemaStruct"), exact = TRUE)
    expect_failure_message(Circle(radius = "a"), "Circle$radius: expected a number, got character: a")
    expect_failure_message(
        Circle(radius = -1e39),
        "Circle$radius: expected a number which fits in a float32, got numeric: -1e+39"
    )
    expect_failure_message(
        Size(width = -2^31, height = 1),
        "Size$width: expected an integer within R's integer range, got numeric: -2147483648"
    )
    expect_failure_message(
        to_wire(PointsGraphData(matrix = matrix(c(1, 1e39), nrow = 1))),
        "value$matrix[1, 2]: does not fit in a float32"
    )
    tree <- function(merge, order, method) {
        structure(list(merge = merge, height = 1, order = order, method = method), class = "hclust")
    }
    expect_failure_message(
        to_wire(PointsGraphData(tree = tree(matrix(c(0.5, 1), ncol = 2), 1:2, "ward"))),
        "value$tree$merge: expected a matrix of 2 columns of whole numbers"
    )
    expect_failure_message(
        to_wire(PointsGraphData(tree = tree(matrix(c(-1, -2), ncol = 2), c(1.5, 2), "ward"))),
        "value$tree$order: expected whole numbers"
    )
    expect_failure_message(
        to_wire(PointsGraphData(tree = tree(matrix(c(-1, -2), ncol = 2), 1:2, 5))),
        "value$tree$method: expected a string"
    )
    placement <- read_case("placement.json")
    placement$value$tree <- list(
        lefts = list(), rights = list(), heights = list(), sizes = list(), order = list(-1), linkage = "ward"
    )
    expect_failure_message(
        from_wire(
            "Placement",
            case_json(placement$value, case_descriptions(placement[["buffers"]])),
            case_buffers(placement[["buffers"]])
        ),
        "value$tree$order[1]: expected a (0-based) index"
    )
})

# The helpers which no field of the fixture schema uses.
test_that("unused helpers", {
    expect_identical(.check_index(2, "path"), 2L)
    expect_failure_message(.check_index(0, "path"), "path: expected a (1-based) index, got numeric: 0")
    expect_failure_message(
        .check_index(2^31, "path"),
        "path: expected a (1-based) index within R's integer range, got numeric: 2147483648"
    )
    expect_identical(.write_index(3L, NULL, "path"), 2L)
    expect_identical(.check_enums(c("a", "b"), FALSE)("a", "path"), "a")
    expect_true(.is_shorthand_array(c(1, 2), FALSE, .is_numeric_or_character))
    expect_true(.is_shorthand_array(matrix(c("a", "b"), nrow = 1), TRUE, .is_numeric_or_character))
    expect_false(.is_shorthand_array(TRUE, TRUE, .is_numeric_or_character))
    expect_false(.is_shorthand_array(NULL, FALSE, is.logical))
    wide <- structure(matrix(c(1, 2^32 - 1), nrow = 1), somegraphs_dtype = "uint32")
    expect_identical(.check_typed_matrix_integers(wide, "path"), wide)
    expect_identical(.check_typed_matrix_integers(matrix(c(1, 2), nrow = 1), "path"), matrix(c(1L, 2L), nrow = 1))
    expect_failure_message(
        .check_matrix_integers(matrix(1.5), "path"),
        "path[1, 1]: expected an integer, got numeric: 1.5"
    )
    expect_identical(.check_typed_matrix_logicals(matrix(TRUE), "path"), matrix(TRUE))
    least <- .read_inline_matrix(list(list(1, -2^31)), "path", "integer")
    expect_identical(least, structure(matrix(c(1, -2^31), nrow = 1), somegraphs_dtype = "int32"))
    expect_identical(.read_typed_matrix_logicals(list(list(TRUE)), NULL, "path"), matrix(TRUE))
    expect_identical(.read_rows("number")(list(list(1, 2)), NULL, "path"), matrix(c(1, 2), nrow = 1))
    expect_failure_message(.read_rows("number")(5, NULL, "path"), "path: expected an array")
    expect_identical(.write_rows(matrix(c(1, 2, 3, 4), nrow = 2), NULL, "path"), list(I(c(1, 3)), I(c(2, 4))))
    expect_failure_message(.write_rows(matrix(numeric(0), 0, 2), NULL, "path"), "path: is empty")
    expect_failure_message(.write_rows(matrix(c(1, Inf), nrow = 1), NULL, "path"), "path[1, 2]: is not finite: Inf")
})

# The file of the real schema, in its own environment, since it defines the same names as the golden file.
real <- new.env()
sys.source(file.path("..", "..", "..", "dist", "r", "somegraphs_schema.R"), envir = real)

test_that("the real schema loads", {
    expect_identical(real$PixelSize(width = 1, height = 2)$height, 2L)
})

# The canonical wire cases of the real schema, which every language reads and writes back as the same values.
test_that("real round trip", {
    directory <- file.path("..", "real_round_trip")
    for (name in sort(list.files(directory, pattern = "\\.json$"))) {
        case <- read_case(name, directory)
        buffers <- case_buffers(case[["buffers"]])
        descriptions <- case_descriptions(case[["buffers"]])
        read <- real$from_wire(case$type, case_json(case$value, descriptions), buffers)
        expect_wire(real$to_wire(read), resolved(case$value, descriptions, buffers), name)
    }
})

# The constructor gets its own name in the global environment, so it doesn't replace the golden file's.
test_that("real completion", {
    assign("real_configuration", real$PointsGraphConfiguration(), envir = globalenv())
    assign("real_points_graph_configuration", real$PointsGraphConfiguration, envir = globalenv())
    on.exit(rm("real_configuration", "real_points_graph_configuration", envir = globalenv()))
    expect_identical(
        completions("real_configuration$"),
        sort(paste0("real_configuration$", names(real$PointsGraphConfiguration())))
    )
    expect_identical(
        completions("real_configuration$points$colors$"),
        sort(paste0("real_configuration$points$colors$", names(real$ColorsConfiguration())))
    )
    palette <- "real_configuration$points$colors$palette$"
    expect_identical(completions(palette), palette)
    expect_identical(grep("=$", completions("real_points_graph_configuration(same"), value = TRUE), "same_scale=")
})
