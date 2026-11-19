# Tests of the generated R code: the golden file of the fixture schema (in scripts/test/golden/r), and that the file of
# the real schema (in dist/r) loads. scripts/test_r.R runs them in the directory of this file, after it sources the
# golden file (so it can measure its coverage).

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
    json$xs <- list(1, 2.5)
    text <- as.character(jsonlite::toJSON(json, auto_unbox = TRUE, null = "null", digits = I(17)))
    expect_identical(from_wire("PointsGraphData", text)$xs, c(1, 2.5))
})

test_that("wire tree", {
    tree <- stats::hclust(stats::dist(c(0, 10, 1)), method = "average")
    data <- PointsGraphData(tree = tree)
    json <- parsed(to_wire(data)$json)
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
})

# The canonical wire cases of every language.
round_trip_directory <- file.path("..", "round_trip")

# A canonical case (or the list of the invalid cases), from its file.
read_case <- function(name) {
    parsed(paste(readLines(file.path(round_trip_directory, name), warn = FALSE), collapse = "\n"))
}

# The float32 buffers of a canonical case.
case_buffers <- function(buffers) {
    lapply(buffers, function(values) writeBin(as.double(unlist(values)), raw(), size = 4, endian = "little"))
}

# JSON text of a parsed canonical value.
case_json <- function(value) {
    as.character(jsonlite::toJSON(value, auto_unbox = TRUE, null = "null", digits = I(17)))
}

# The valid cases, which every language reads and writes back unchanged.
test_that("round trip", {
    names <- sort(setdiff(list.files(round_trip_directory, pattern = "\\.json$"), "invalid.json"))
    for (name in names) {
        case <- read_case(name)
        buffers <- case_buffers(case$buffers)
        wire <- to_wire(from_wire(case$type, case_json(case$value), buffers))
        expect_equal(parsed(wire$json), case$value, tolerance = 0, info = name)
        expect_identical(wire$buffers, buffers, info = name)
        if (isTRUE(case$is_default)) {
            wire <- to_wire(do.call(get(case$type, mode = "function"), list()))
            expect_equal(parsed(wire$json), case$value, tolerance = 0, info = name)
            expect_identical(wire$buffers, buffers, info = name)
        }
    }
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
            buffers <- list()
        } else {
            base <- read_case(case$base)
            type_name <- base$type
            value <- base$value
            buffers <- case_buffers(base$buffers)
        }
        for (patch in case$patches) {
            is_removed <- is.null(patch$set)
            value <- patched(value, if (is_removed) patch$remove else patch$set, patch$to, is_removed)
        }
        if (!is.null(case$byte_buffers)) {
            buffers <- lapply(case$byte_buffers, function(bytes) as.raw(unlist(bytes)))
        } else if (!is.null(case[["buffers"]])) {
            buffers <- case_buffers(case[["buffers"]])
        }
        message <- case$error$message
        for (index in regmatches(message, gregexpr("\\{[0-9]+\\}", message))[[1]]) {
            message <- sub(index, as.integer(gsub("[{}]", "", index)) + 1, message, fixed = TRUE)
        }
        expect_failure_message(
            from_wire(type_name, case_json(value), buffers),
            paste0(r_path(case$error$path), ": ", message)
        )
    }
})

test_that("more failures", {
    expect_s3_class(Triangle(), c("Triangle", "Polygon", "Shape", "SchemaStruct"), exact = TRUE)
    expect_failure_message(Circle(radius = "a"), "Circle$radius: expected a number, got character: a")
    expect_failure_message(
        to_wire(PointsGraphData(matrix = list(c(1, Inf)))),
        "value$matrix[1, 2]: is not finite: Inf"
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
})

# The helpers which no field of the fixture schema uses.
test_that("unused helpers", {
    expect_identical(.check_index(2, "path"), 2L)
    expect_failure_message(.check_index(0, "path"), "path: expected a (1-based) index, got numeric: 0")
    expect_identical(.write_index(3L, NULL, "path"), 2L)
    expect_identical(.check_enums(c("a", "b"))(FALSE)("a", "path"), "a")
})

test_that("the real schema loads", {
    real <- new.env()
    sys.source(file.path("..", "..", "..", "dist", "r", "somegraphs_schema.R"), envir = real)
    expect_identical(real$PixelSize(width = 1, height = 2)$height, 2L)
})
