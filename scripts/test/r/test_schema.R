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

test_that("wire graph", {
    graph <- PointsGraph(
        data = PointsGraphData(
            xs = c(1.5, 2.5),
            names = c("a", "b"),
            labels = c("x", NA),
            order = c(2, 1),
            matrix = list(c(1, 2), c(3, 4)),
            selection = c(1, 2)
        ),
        configuration = PointsGraphConfiguration(mode = "slow", shape = 2, palette = c(A = "red"), width = 600)
    )
    wire <- to_wire(graph)
    json <- parsed(wire$json)
    expect_identical(json$kind, "PointsGraph")
    expect_identical(json$data$kind, "PointsGraphData")
    expect_identical(json$data$order, list(1L, 0L))
    expect_identical(json$data$labels, list("x", NULL))
    expect_identical(json$data$xs, list(`$buffer` = 0L, dtype = "float32", length = 2L))
    expect_identical(readBin(wire$buffers[[1]], "double", n = 2, size = 4, endian = "little"), c(1.5, 2.5))
    expect_true("sizes" %in% names(json$data))
    expect_null(json$data$sizes)
    expect_identical(json$configuration$shape, list(kind = "Circle", radius = 2L))
    expect_identical(json$configuration$mode, "slow")
    expect_identical(json$configuration$palette$keys, list("A"))
    expect_identical(round_trip("PointsGraph", graph), graph)
    expect_identical(round_trip("Graph", graph), graph)
})

test_that("wire numbers", {
    expect_identical(round_trip("Box", Box(x0 = 0.1 + 0.2, x1 = 1e-300))$x0, 0.1 + 0.2)
    expect_identical(round_trip("Box", Box(x0 = 0.1 + 0.2, x1 = 1e-300))$x1, 1e-300)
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

test_that("wire outputs", {
    placement <- Placement(
        order = c(3, 1, 2),
        tree = NULL,
        bounds = Box(),
        mode = "fast",
        scales = 0.5,
        status = "partial"
    )
    expect_identical(round_trip("Placement", placement), placement)
    expect_identical(round_trip("Outcome", Failed(message = "oops")), Failed(message = "oops"))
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

test_that("wire failures to read", {
    wire <- to_wire(PointsGraph())
    # Read a modified copy of the graph's JSON, with the graph's buffers.
    read_modified <- function(modify, buffers = wire$buffers) {
        json <- modify(parsed(wire$json))
        text <- as.character(jsonlite::toJSON(json, auto_unbox = TRUE, null = "null", digits = I(17)))
        from_wire("PointsGraph", text, buffers, name = "graph")
    }
    expect_failure_message(
        read_modified(function(json) {
            json$configuration$shape$kind <- "Hexagon"
            json
        }),
        "graph$configuration$shape$kind: is not a kind of Shape: \"Hexagon\""
    )
    expect_failure_message(
        read_modified(function(json) {
            json$data$names <- NULL
            json
        }),
        "graph$data$names: is missing"
    )
    expect_failure_message(
        read_modified(function(json) {
            json$data$sise <- 1
            json
        }),
        "graph$data$sise: is not a field"
    )
    expect_failure_message(
        read_modified(function(json) {
            json$configuration$title <- 3
            json
        }),
        "graph$configuration$title: expected a string"
    )
    expect_failure_message(
        read_modified(function(json) {
            json$configuration$mode <- "medium"
            json
        }),
        "graph$configuration$mode: is not a Mode: \"medium\""
    )
    expect_failure_message(
        read_modified(function(json) {
            json$kind <- "BarsGraph"
            json
        }),
        "graph$kind: expected \"PointsGraph\""
    )
    expect_failure_message(
        read_modified(function(json) {
            json$data$order <- list(0, -1)
            json
        }),
        "graph$data$order[2]: expected a (0-based) index"
    )
    expect_failure_message(
        read_modified(function(json) {
            json$data$order <- list(TRUE)
            json
        }),
        "graph$data$order[1]: expected an integer"
    )
    expect_failure_message(
        read_modified(function(json) {
            json$data$matrix <- list(list(1, "x"))
            json
        }),
        "graph$data$matrix[1, 2]: expected a number"
    )
    expect_failure_message(
        read_modified(function(json) {
            json$data$tree <- list(
                lefts = list(0, 3),
                rights = list(1, 2),
                heights = list(1, 2),
                sizes = list(2, 3),
                order = list(0, 0, 1),
                linkage = "ward"
            )
            json
        }),
        "graph$data$tree$order: expected a permutation of the leaves"
    )
    expect_failure_message(
        read_modified(function(json) {
            json$data$xs$dtype <- "float64"
            json
        }),
        "graph$data$xs$dtype: expected \"float32\""
    )
    expect_failure_message(
        read_modified(identity, list()),
        "graph$data$xs: refers to the buffer 0, but there are only 0"
    )
    expect_failure_message(
        read_modified(identity, list(as.raw(1:2))),
        "graph$data$xs: the buffer 0 has 2 bytes, but 0 float32 elements need 0"
    )
    expect_failure_message(
        read_modified(identity, c(wire$buffers, list(raw(0)))),
        "graph: the buffer 1 isn't referenced"
    )
    expect_failure_message(from_wire("Box", "5"), "value: expected an object")
    expect_failure_message(
        from_wire("Nope", "{}"),
        "from_wire: expected the name of a type of the schema, got character: Nope"
    )
    expect_failure_message(
        from_wire("Box", "{}", list(1)),
        "from_wire: expected a list of raw vectors, got list of length 1"
    )
})

# The canonical wire cases, which every language reads and writes back unchanged.
test_that("round trip", {
    for (path in sort(list.files(file.path("..", "round_trip"), pattern = "\\.json$", full.names = TRUE))) {
        case <- parsed(paste(readLines(path, warn = FALSE), collapse = "\n"))
        buffers <- lapply(case$buffers, function(values) {
            writeBin(as.double(unlist(values)), raw(), size = 4, endian = "little")
        })
        json <- as.character(jsonlite::toJSON(case$value, auto_unbox = TRUE, null = "null", digits = I(17)))
        wire <- to_wire(from_wire(case$type, json, buffers))
        expect_equal(parsed(wire$json), case$value, tolerance = 0, info = basename(path))
        expect_identical(wire$buffers, buffers, info = basename(path))
    }
})

test_that("more failures", {
    expect_s3_class(Triangle(), c("Triangle", "Polygon", "Shape", "SchemaStruct"), exact = TRUE)
    expect_failure_message(Circle(radius = "a"), "Circle$radius: expected a number, got character: a")
    expect_failure_message(from_wire("Box", 5), "from_wire: expected JSON text, got numeric: 5")
    expect_failure_message(from_wire("Outcome", "5"), "value: expected an object")
    expect_failure_message(
        from_wire("Outcome", "{\"kind\": \"Lost\"}"),
        "value$kind: is not a kind of Outcome: \"Lost\""
    )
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

test_that("more failures to read", {
    wire <- to_wire(PointsGraph())
    read_modified <- function(modify) {
        json <- modify(parsed(wire$json))
        text <- as.character(jsonlite::toJSON(json, auto_unbox = TRUE, null = "null", digits = I(17)))
        from_wire("PointsGraph", text, wire$buffers, name = "graph")
    }
    tree <- list(lefts = list(0), rights = list(1), heights = list(1), sizes = list(2), order = list(0, 1))
    with_tree <- function(changes) {
        function(json) {
            changed <- tree
            changed[names(changes)] <- changes
            json$data$tree <- c(changed, linkage = "ward")
            json
        }
    }
    expect_failure_message(
        read_modified(function(json) {
            json$configuration$is_shown <- 1
            json
        }),
        "graph$configuration$is_shown: expected a boolean"
    )
    expect_failure_message(
        read_modified(with_tree(list(lefts = 5))),
        "graph$data$tree$lefts: expected an array"
    )
    expect_failure_message(
        read_modified(with_tree(list(rights = list()))),
        "graph$data$tree: expected as many lefts, rights, heights and sizes"
    )
    expect_failure_message(
        read_modified(with_tree(list(order = list(0, 1, 2)))),
        "graph$data$tree: expected one more leaf in the order than merges"
    )
    expect_failure_message(
        read_modified(with_tree(list(sizes = list(3)))),
        "graph$data$tree$sizes: expected the size of merge 1 to be the number of leaves under it"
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
