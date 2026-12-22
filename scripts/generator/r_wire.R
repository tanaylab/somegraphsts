# The lines marked ONLY SEEMS TESTED are in closures which a factory makes while the file is sourced. covr never counts
# these lines, though the tests run them.

# How to write each struct to the wire and read it back, by the name of the struct: its `kind` (or `NULL` for a struct
# which isn't a union member), and a `write` and a `read` function per field.
.struct_wire <- list()

# The leaves of each union, by the name of the union.
.union_members <- list()

#' Convert a value of a type of the schema to its wire form.
#'
#' The wire form is JSON text, and the binary buffers it refers to. The JSON is an envelope,
#' \code{{"version": ..., "buffers": ..., "value": ...}}, whose \code{version} is \code{schema_version}, and whose
#' \code{buffers} describe each buffer: \code{{"dtype": ..., "length": ...}} for a vector, and
#' \code{{"dtype": ..., "rows": ..., "columns": ..., "layout": "column_major"}} for a matrix. Indices become 0-based,
#' except those written as a buffer. These stay 1-based, and their reference says \code{"base": 1}, unless their dtype
#' can't hold the largest of them. Trees become the SciPy linkage layout. This fails, naming the path (starting with
#' \code{name}), for a value which can't be on the wire, such as a non-finite number, an invalid tree, an empty vector
#' or matrix of scalars, or a field of the wrong type.
#'
#' Each vector or matrix which may be a buffer is written as one: a raw vector of its little-endian values. A matrix is
#' written in R's column-major order, as is. Values of the same description and the same bytes share one buffer. R has
#' fewer types than the wire, so the dtype comes from the value's type: a \code{double} is written as
#' \code{"float32"}, an \code{integer} as \code{"int32"}, a
#' \code{logical} as \code{"bool"} (a byte of 0 or 1), and a \code{character} as \code{"string"} (UTF-8, with a NUL
#' after each string). A \code{"somegraphs_dtype"} attribute of the vector overrides this, e.g.
#' \code{attr(values, "somegraphs_dtype") <- "float64"}. It must be a dtype of the field's elements: \code{"float32"},
#' \code{"float64"}, \code{"int8"}, \code{"int16"}, \code{"int32"}, \code{"uint8"}, \code{"uint16"} or
#' \code{"uint32"} for numbers, one of the integer dtypes for integers and indices, \code{"bool"}
#' for logicals, and \code{"string"} for strings. A value which doesn't fit the dtype (e.g. a fraction for
#' \code{"int8"}, or a number too large for \code{"float32"}) fails. \code{from_wire} sets this attribute, so a value
#' read from the wire is written back with the same dtype. R operations which drop attributes (such as \code{c()})
#' fall back to the defaults.
#'
#' @param value A struct of the schema.
#' @param name The name of the value in the paths of the errors.
#' @return A list of the \code{json} text and the \code{buffers} (a list of raw vectors).
#' @export
to_wire <- function(value, name = "value") {
    writer <- new.env()
    writer$buffers <- list()
    writer$descriptions <- list()
    json_value <- .write_struct(value, writer, name)
    wire <- list(version = schema_version, buffers = writer$descriptions, value = json_value)
    json <- jsonlite::toJSON(wire, auto_unbox = TRUE, null = "null", na = "null", digits = I(17))
    list(json = as.character(json), buffers = writer$buffers)
}

#' Build a value of a type of the schema from its wire form.
#'
#' The JSON is an envelope, \code{{"version": ..., "buffers": ..., "value": ...}}, whose \code{version} must be
#' \code{schema_version}, and whose \code{buffers} describe each buffer: \code{{"dtype": ..., "length": ...}} for a
#' vector, and \code{{"dtype": ..., "rows": ..., "columns": ..., "layout": ...}} for a matrix, whose layout is
#' \code{"row_major"} or \code{"column_major"}. Indices become 1-based, and trees become \code{hclust}. A matrix becomes
#' an R \code{matrix}, so a \code{"row_major"} buffer is transposed (a copy). A vector or matrix sent as a buffer has a
#' \code{"somegraphs_dtype"} attribute, which \code{to_wire} uses to write it back (see \code{to_wire}). R holds the
#' elements of a \code{"float32"}, \code{"float64"} or \code{"uint32"} buffer as doubles, those of the other integer
#' dtypes as integers, those of a
#' \code{"bool"} buffer as logicals, and those of a \code{"string"} buffer as characters. Each buffer is decoded once,
#' however many references share it. A vector or matrix sent inline (as a JSON array, of rows for a matrix) has no
#' \code{"somegraphs_dtype"} attribute. Its numbers are integers if each is a JSON integer which fits in an
#' \code{"int32"}, as every language reads them, and doubles otherwise. This fails, naming the path (starting with
#' \code{name}), for anything which doesn't fit the type, such as an empty vector or matrix of scalars, and if a buffer
#' isn't referenced.
#'
#' @param type_name The name of a struct or of a union of the schema.
#' @param json The JSON text.
#' @param buffers The binary buffers (a list of raw vectors) the JSON refers to.
#' @param name The name of the value in the paths of the errors.
#' @return The value.
#' @export
from_wire <- function(type_name, json, buffers = list(), name = "value") {
    if (!.is_string_scalar(type_name) || !(type_name %in% c(names(.struct_wire), names(.union_members)))) {
        .type_fail("from_wire", "the name of a type of the schema", type_name)
    }
    if (!.is_string_scalar(json)) {
        .type_fail("from_wire", "JSON text", json)
    }
    if (!is.list(buffers) || !all(vapply(buffers, is.raw, logical(1)))) {
        .type_fail("from_wire", "a list of raw vectors", buffers)
    }
    envelope <- jsonlite::fromJSON(json, simplifyVector = FALSE)
    if (
        !.is_json_object(envelope) ||
            !setequal(names(envelope), c("version", "buffers", "value")) ||
            length(envelope) != 3 ||
            !.is_json_array(envelope$buffers)
    ) {
        .fail(name, "expected {version, buffers, value}")
    }
    if (!identical(envelope$version, schema_version)) {
        version <- jsonlite::toJSON(envelope$version, auto_unbox = TRUE, null = "null")
        .fail(name, paste0("has the schema version ", version, ", not \"", schema_version, "\""))
    }
    reader <- new.env()
    reader$buffers <- buffers
    reader$descriptions <- .read_descriptions(envelope$buffers, length(buffers), name)
    reader$decoded <- vector("list", length(buffers))
    reader$shifted <- vector("list", length(buffers))
    read <- if (type_name %in% names(.union_members)) .read_union(type_name) else .read_struct(type_name)
    value <- read(envelope$value, reader, name)
    unreferenced <- which(vapply(reader$decoded, is.null, logical(1)))
    if (length(unreferenced) > 0) {
        .fail(name, paste0("the buffer ", unreferenced[1] - 1, " isn't referenced"))
    }
    value
}

# The descriptions of the buffers of a message, one for each of the `n_buffers` buffers: `{dtype, length}` for a
# vector, and `{dtype, rows, columns, layout}` for a matrix. A matrix's `length` is its number of elements.
.read_descriptions <- function(json, n_buffers, name) {
    if (length(json) != n_buffers) {
        .fail(name, paste0("there are ", length(json), " buffer descriptions, but ", n_buffers, " buffers"))
    }
    lapply(seq_along(json), function(index) {
        description <- .description(json[[index]])
        if (is.null(description)) {
            .fail(name, paste0(
                "the buffer ", index - 1, " isn't described as {dtype, length} or {dtype, rows, columns, layout}"
            ))
        }
        if (!(description$dtype %in% c(names(.dtype_sizes), "string"))) {
            .fail(name, paste0("the buffer ", index - 1, " has an unknown dtype: \"", description$dtype, "\""))
        }
        description
    })
}

# The description of a buffer, from its parsed JSON, or `NULL` if the JSON isn't one.
.description <- function(json) {
    if (!.is_json_object(json) || !.is_string_scalar(json[["dtype"]])) {
        return(NULL)
    }
    keys <- names(json)
    if (length(keys) == 2 && setequal(keys, c("dtype", "length")) && .is_size(json[["length"]])) {
        return(list(dtype = json[["dtype"]], length = as.double(json[["length"]])))
    }
    is_matrix <- length(keys) == 4 && setequal(keys, c("dtype", "rows", "columns", "layout"))
    if (
        is_matrix && .is_size(json[["rows"]]) && .is_size(json[["columns"]]) &&
            .is_string_scalar(json[["layout"]]) && json[["layout"]] %in% c("row_major", "column_major")
    ) {
        rows <- as.double(json[["rows"]])
        columns <- as.double(json[["columns"]])
        return(list(
            dtype = json[["dtype"]], length = rows * columns, rows = rows, columns = columns, layout = json[["layout"]]
        ))
    }
    NULL
}

# Whether parsed JSON is the size of a buffer: a whole number, at least 1.
.is_size <- function(json) {
    is.numeric(json) && length(json) == 1 && .is_whole_number(json) && json >= 1
}

# The path of a field of a value.
.field_path <- function(path, name) {
    paste0(path, "$", name)
}

.write_struct <- function(value, writer, path) {
    struct_name <- class(value)[1]
    wire <- .struct_wire[[struct_name]]
    if (!inherits(value, "SchemaStruct") || is.null(wire)) {
        .type_fail(path, "a struct of the schema", value)
    }
    json <- if (is.null(wire$kind)) structure(list(), names = character(0)) else list(kind = wire$kind)
    checks <- .struct_fields[[struct_name]]
    for (name in names(wire$fields)) {
        field_path <- .field_path(path, name)
        field <- checks[[name]](value[[name]], field_path)
        json[name] <- list(wire$fields[[name]]$write(field, writer, field_path))
    }
    json
}

.write_value <- function(value, writer, path) {
    value
}

.write_number <- function(value, writer, path) {
    if (!is.finite(value)) {
        .fail(path, paste0("is not finite: ", format(value)))
    }
    value
}

.write_index <- function(value, writer, path) {
    value - 1L
}

# A vector of scalars, which stays an array even when it has one element.
.write_values <- function(value, writer, path) {
    I(value)
}

# A vector of numbers, whose `NA` elements are null. Only the check of a vector of nullable numbers lets an `NA`
# through. A NaN is never null, so it fails like an infinity.
.write_numbers <- function(value, writer, path) {
    is_invalid <- is.nan(value) | is.infinite(value)
    if (any(is_invalid)) {
        invalid <- which(is_invalid)[1]
        .fail(.element_path(path, invalid), paste0("is not finite: ", format(value[[invalid]])))
    }
    I(value)
}

# Fail unless each number of a vector or a matrix is finite. The first which isn't is reported at its path, as `NaN`,
# `Inf`, `-Inf` or `NA`.
.check_finite <- function(value, path) {
    if (!all(is.finite(value))) {
        invalid <- which(!is.finite(value))[1]
        .fail(.value_path(path, value, invalid), paste0("is not finite: ", format(value[[invalid]])))
    }
}

.write_indices <- function(value, writer, path) {
    I(value - 1L)
}

.write_list <- function(write_element) {
    function(value, writer, path) { # ONLY SEEMS TESTED
        write_one <- function(index) { # ONLY SEEMS TESTED
            write_element(value[[index]], writer, .element_path(path, index)) # ONLY SEEMS TESTED
        }
        lapply(seq_along(value), write_one) # ONLY SEEMS TESTED
    }
}

.write_maybe <- function(write_value) {
    function(value, writer, path) { # ONLY SEEMS TESTED
        if (is.null(value)) NULL else write_value(value, writer, path) # ONLY SEEMS TESTED
    }
}

# The writer of a vector of scalars, which must not be empty.
.write_nonempty <- function(write_value) {
    function(value, writer, path) { # ONLY SEEMS TESTED
        if (length(value) == 0) { # ONLY SEEMS TESTED
            .fail(path, "is empty") # ONLY SEEMS TESTED
        }
        write_value(value, writer, path) # ONLY SEEMS TESTED
    }
}

# A matrix written inline, as a list of its rows, which must not be empty. Its numbers must be finite.
.write_rows <- function(value, writer, path) {
    if (length(value) == 0) {
        .fail(path, "is empty")
    }
    if (is.numeric(value)) {
        .check_finite(value, path)
    }
    lapply(seq_len(nrow(value)), function(row) I(value[row, ]))
}

# The dtype a vector is written as, by its type, unless its "somegraphs_dtype" attribute says otherwise.
.default_dtypes <- list(double = "float32", integer = "int32", logical = "bool", character = "string")

# The size in bytes of an element of each dtype (except `string`).
.dtype_sizes <- list(
    float32 = 4, float64 = 8, int8 = 1, int16 = 2, int32 = 4, uint8 = 1, uint16 = 2, uint32 = 4, bool = 1
)

# The range of the values of each integer dtype: its least value, and the least value beyond it.
.integer_ranges <- list(
    int8 = c(-2^7, 2^7), int16 = c(-2^15, 2^15), int32 = c(-2^31, 2^31),
    uint8 = c(0, 2^8), uint16 = c(0, 2^16), uint32 = c(0, 2^32)
)

# The dtype a vector is written as: its "somegraphs_dtype" attribute, or else the default of its type.
.vector_dtype <- function(value) {
    dtype <- attr(value, "somegraphs_dtype", exact = TRUE)
    if (is.null(dtype)) .default_dtypes[[typeof(value)]] else dtype
}

# A vector or a matrix which may be a buffer, which is written as one. A matrix is written `column_major`, as R holds
# it. It shares the buffer of an earlier value of the same description and the same bytes. It must not be empty.
.write_buffer <- function(value, writer, path) {
    if (length(value) == 0) {
        .fail(path, "is empty")
    }
    dtype <- .vector_dtype(value)
    bytes <- .buffer_bytes(value, dtype, path)
    description <- if (is.matrix(value)) {
        list(dtype = dtype, rows = nrow(value), columns = ncol(value), layout = "column_major")
    } else {
        list(dtype = dtype, length = length(value))
    }
    for (index in seq_along(writer$buffers)) {
        if (identical(writer$descriptions[[index]], description) && identical(writer$buffers[[index]], bytes)) {
            return(list(`$buffer` = index - 1))
        }
    }
    writer$buffers[[length(writer$buffers) + 1]] <- bytes
    writer$descriptions[[length(writer$descriptions) + 1]] <- description
    list(`$buffer` = length(writer$buffers) - 1)
}

# A vector of (1-based) indices which may be a buffer. It is written as is, with a base of 1, unless its dtype can't
# hold its largest index. Then it is written 0-based.
.write_index_buffer <- function(value, writer, path) {
    range <- .integer_ranges[[.vector_dtype(value)]]
    if (length(value) > 0 && !is.null(range) && max(value) >= range[2]) {
        return(.write_buffer(value - 1L, writer, path))
    }
    reference <- .write_buffer(value, writer, path)
    reference$base <- 1L
    reference
}

# The path of an element of a vector or a matrix, by its index in the value (in column-major order for a matrix).
.value_path <- function(path, value, index) {
    if (is.matrix(value)) {
        n_rows <- nrow(value)
        .element_path(.element_path(path, (index - 1) %% n_rows + 1), (index - 1) %/% n_rows + 1)
    } else {
        .element_path(path, index)
    }
}

# The bytes of the buffer of the values of a vector or a matrix (in column-major order), as elements of a dtype.
.buffer_bytes <- function(value, dtype, path) {
    values <- as.vector(value)
    if (dtype == "string") {
        return(writeBin(enc2utf8(values), raw()))
    }
    if (dtype == "bool") {
        return(writeBin(as.integer(values), raw(), size = 1))
    }
    if (dtype %in% c("float32", "float64")) {
        .check_finite(value, path)
        size <- .dtype_sizes[[dtype]]
        bytes <- writeBin(as.double(values), raw(), size = size, endian = "little")
        written <- readBin(bytes, "double", length(values), size, endian = "little")
        overflows <- which(!is.finite(written))
        if (length(overflows) > 0) {
            .fail(.value_path(path, value, overflows[1]), paste0("does not fit in a ", dtype))
        }
        return(bytes)
    }
    range <- .integer_ranges[[dtype]]
    misfits <- which(!(.is_whole_number(values) & values >= range[1] & values < range[2]))
    if (length(misfits) > 0) {
        article <- if (startsWith(dtype, "u")) "a" else "an"
        .fail(.value_path(path, value, misfits[1]), paste0("does not fit in ", article, " ", dtype))
    }
    writeBin(.int32_bits(values), raw(), size = .dtype_sizes[[dtype]], endian = "little")
}

# R integers with the 32 bits of whole numbers in [-2^31, 2^32). The bits of a number of 2^31 or more are those of its
# two's complement, and the bits of -2^31 are those of `NA_integer_`.
.int32_bits <- function(values) {
    values <- .signed_values(as.double(values))
    bits <- rep(NA_integer_, length(values))
    is_regular <- values != -2^31
    bits[is_regular] <- as.integer(values[is_regular])
    bits
}

# The wire node of an `hclust` node: the leaf `-i` is `i - 1`, and the merge `i` is `n_leaves + i - 1`. A node which is
# neither is `-1`, which the tree check rejects.
.wire_node <- function(node, n_leaves) {
    node <- as.integer(node)
    if (node >= -n_leaves && node <= -1) {
        -node - 1L
    } else if (node >= 1) {
        n_leaves + node - 1L
    } else {
        -1L
    }
}

# The number of leaves under a wire node, given the sizes of the merges so far. A node which isn't a leaf or an earlier
# merge has none, and the tree check rejects it.
.wire_node_size <- function(node, sizes, n_leaves) {
    if (node >= 0 && node < n_leaves) {
        1L
    } else if (node >= n_leaves && node < n_leaves + length(sizes)) {
        sizes[[node - n_leaves + 1]]
    } else {
        0L
    }
}

.write_tree <- function(value, writer, path) {
    merge <- value[["merge"]]
    order <- value[["order"]]
    if (!is.numeric(merge) || !is.matrix(merge) || ncol(merge) != 2 || !all(.is_whole(merge))) {
        .fail(.field_path(path, "merge"), "expected a matrix of 2 columns of whole numbers")
    }
    if (!is.numeric(order) || !all(.is_whole(order))) {
        .fail(.field_path(path, "order"), "expected whole numbers")
    }
    if (!.is_string_scalar(value[["method"]])) {
        .fail(.field_path(path, "method"), "expected a string")
    }
    n_leaves <- length(order)
    lefts <- vapply(merge[, 1], .wire_node, integer(1), n_leaves = n_leaves)
    rights <- vapply(merge[, 2], .wire_node, integer(1), n_leaves = n_leaves)
    sizes <- integer(0)
    for (index in seq_along(lefts)) {
        size <- .wire_node_size(lefts[[index]], sizes, n_leaves) + .wire_node_size(rights[[index]], sizes, n_leaves)
        sizes <- c(sizes, size)
    }
    heights <- as.double(value[["height"]])
    .check_finite(heights, .field_path(path, "height"))
    order <- as.integer(order) - 1L
    .check_tree(lefts, rights, heights, sizes, order, path)
    list(
        lefts = I(lefts),
        rights = I(rights),
        heights = I(heights),
        sizes = I(sizes),
        order = I(order),
        linkage = value[["method"]]
    )
}

# Fail unless a tree in SciPy's linkage layout (with 0-based nodes and leaves) is valid: each merge joins two earlier
# nodes which no other merge joins, its size is the number of leaves under it, and the order is the left-first order of
# the merges' leaves (a permutation of the leaves).
.check_tree <- function(lefts, rights, heights, sizes, order, path) {
    n_merges <- length(lefts)
    if (length(rights) != n_merges || length(heights) != n_merges || length(sizes) != n_merges) {
        .fail(path, "expected as many lefts, rights, heights and sizes")
    }
    n_leaves <- length(order)
    if (if (n_merges == 0) n_leaves > 1 else n_leaves != n_merges + 1) {
        .fail(path, "expected one more leaf in the order than merges")
    }
    if (!identical(sort(as.integer(order)), seq_len(n_leaves) - 1L)) {
        .fail(.field_path(path, "order"), "expected a permutation of the leaves")
    }
    is_joined <- rep(FALSE, n_leaves + n_merges)
    for (merge in seq_len(n_merges)) {
        n_merged_leaves <- 0
        for (node in c(lefts[[merge]], rights[[merge]])) {
            if (node < 0 || node >= n_leaves + merge - 1 || is_joined[[node + 1]]) {
                .fail(path, paste0("expected merge ", merge, " to join two earlier nodes which no other merge joins"))
            }
            is_joined[[node + 1]] <- TRUE
            n_merged_leaves <- n_merged_leaves + if (node < n_leaves) 1 else sizes[[node - n_leaves + 1]]
        }
        if (sizes[[merge]] != n_merged_leaves) {
            .fail(
                .field_path(path, "sizes"),
                paste0("expected the size of merge ", merge, " to be the number of leaves under it")
            )
        }
    }
    .check_left_first_order(lefts, rights, sizes, order, path)
}

# Fail unless the order of a valid tree (with 0-based nodes and leaves) is the left-first order of the merges' leaves.
# Each merge's leaves take a range of positions, the root's (the last merge's) all of them. A merge's left node takes
# the start of its range, and its right node the rest. Each merge's nodes are its earlier nodes, so going down from the
# root visits each merge after its parent.
.check_left_first_order <- function(lefts, rights, sizes, order, path) {
    n_leaves <- length(order)
    starts <- rep(0, length(lefts))
    for (merge in rev(seq_along(lefts))) {
        start <- starts[[merge]]
        for (node in c(lefts[[merge]], rights[[merge]])) {
            if (node >= n_leaves) {
                starts[[node - n_leaves + 1]] <- start
                start <- start + sizes[[node - n_leaves + 1]]
            } else if (order[[start + 1]] == node) {
                start <- start + 1
            } else {
                .fail(
                    .field_path(path, "order"),
                    paste0(
                        "expected the left-first order of the merges, with leaf ", node + 1, " at position ", start + 1
                    )
                )
            }
        }
    }
}

# Whether parsed JSON is an object (which `jsonlite` parses into a named list, possibly with no names).
.is_json_object <- function(json) {
    is.list(json) && !is.null(names(json))
}

# Whether parsed JSON is an array (which `jsonlite` parses into an unnamed list).
.is_json_array <- function(json) {
    is.list(json) && is.null(names(json))
}

# Fail unless the JSON is an object with exactly the `names` (and the `kind`, if not `NULL`).
.read_object <- function(json, path, names, kind) {
    if (!.is_json_object(json)) {
        .fail(path, "expected an object")
    }
    for (key in names(json)) {
        if (!(key %in% names) && !(!is.null(kind) && key == "kind")) {
            .fail(.field_path(path, key), "is not a field")
        }
    }
    for (name in names) {
        if (!(name %in% names(json))) {
            .fail(.field_path(path, name), "is missing")
        }
    }
    if (!is.null(kind) && !identical(json[["kind"]], kind)) {
        .fail(.field_path(path, "kind"), paste0("expected \"", kind, "\""))
    }
    json
}

.read_bool <- function(json, reader, path) {
    if (!is.logical(json) || length(json) != 1) {
        .fail(path, "expected a boolean")
    }
    json
}

.read_int <- function(json, reader, path) {
    if (!is.numeric(json) || length(json) != 1 || !.is_whole_number(json)) {
        .fail(path, "expected an integer")
    }
    if (!.is_in_integer_range(json)) {
        .fail(path, "does not fit in an int32")
    }
    as.integer(json)
}

.read_number <- function(json, reader, path) {
    if (!is.numeric(json) || length(json) != 1) {
        .fail(path, "expected a number")
    }
    as.double(json)
}

# The value of a number field (not an element of an array), which must fit in a float32.
.read_float <- function(json, reader, path) {
    number <- .read_number(json, reader, path)
    if (!.is_in_float32_range(number)) {
        .fail(path, "does not fit in a float32")
    }
    number
}

.read_str <- function(json, reader, path) {
    if (!is.character(json) || length(json) != 1) {
        .fail(path, "expected a string")
    }
    json
}

.read_index <- function(json, reader, path) {
    index <- .read_int(json, reader, path)
    if (index < 0) {
        .fail(path, "expected a (0-based) index")
    }
    if (index == .Machine$integer.max) {
        .fail(path, "does not fit in an int32")
    }
    index + 1L
}

.read_enum <- function(enum_name, values) {
    function(json, reader, path) { # ONLY SEEMS TESTED
        text <- .read_str(json, reader, path) # ONLY SEEMS TESTED
        if (!(text %in% values)) { # ONLY SEEMS TESTED
            .fail(path, paste0("is not a ", enum_name, ": \"", text, "\"")) # ONLY SEEMS TESTED
        }
        text # ONLY SEEMS TESTED
    }
}

.read_struct <- function(struct_name) {
    function(json, reader, path) {
        wire <- .struct_wire[[struct_name]]
        .read_object(json, path, names(wire$fields), wire$kind)
        fields <- lapply(names(wire$fields), function(name) {
            wire$fields[[name]]$read(json[[name]], reader, .field_path(path, name))
        })
        do.call(get(struct_name, mode = "function"), stats::setNames(fields, names(wire$fields)))
    }
}

.read_union <- function(union_name) {
    function(json, reader, path) {
        if (!.is_json_object(json)) {
            .fail(path, "expected an object")
        }
        kind <- .read_str(json[["kind"]], reader, .field_path(path, "kind"))
        if (!(kind %in% .union_members[[union_name]])) {
            .fail(.field_path(path, "kind"), paste0("is not a kind of ", union_name, ": \"", kind, "\""))
        }
        .read_struct(kind)(json, reader, path)
    }
}

# A JSON array, read as a list, each of whose elements is read by `read_element`.
.read_list <- function(read_element) {
    function(json, reader, path) { # ONLY SEEMS TESTED
        if (!is.list(json) || !is.null(names(json))) { # ONLY SEEMS TESTED
            .fail(path, "expected an array") # ONLY SEEMS TESTED
        }
        read_one <- function(index) read_element(json[[index]], reader, .element_path(path, index)) # ONLY SEEMS TESTED
        lapply(seq_along(json), read_one) # ONLY SEEMS TESTED
    }
}

# A JSON array, read as an atomic vector like the `prototype` (e.g. `character(1)`), each of whose elements is read by
# `read_element`. It may be empty only if `can_be_empty`.
.read_vector <- function(read_element, prototype, can_be_empty = TRUE) {
    function(json, reader, path) {
        if (!is.list(json) || !is.null(names(json))) {
            .fail(path, "expected an array")
        }
        if (!can_be_empty && length(json) == 0) {
            .fail(path, "is empty")
        }
        vapply(
            seq_along(json),
            function(index) read_element(json[[index]], reader, .element_path(path, index)),
            prototype
        )
    }
}

.read_maybe <- function(read_value) {
    function(json, reader, path) { # ONLY SEEMS TESTED
        if (is.null(json)) NULL else read_value(json, reader, path) # ONLY SEEMS TESTED
    }
}

# A nullable element of a vector, which is the `na` value (e.g. `NA_character_`) when it's null.
.read_or_na <- function(read_value, na) {
    function(json, reader, path) {
        if (is.null(json)) na else read_value(json, reader, path)
    }
}

# The name of the elements of each kind (a name of `.element_dtypes`) in errors.
.element_names <- list(
    number = "numbers",
    integer = "integers",
    index = "integers",
    boolean = "booleans",
    string = "strings",
    number_or_string = "numbers or strings"
)

# The maker of readers of vectors of the elements of a `kind` (a name of `.element_dtypes`), given either inline or as
# a reference to a binary buffer.
.read_bufferable <- function(kind) {
    function(json, reader, path) { # ONLY SEEMS TESTED
        if (.is_json_object(json)) { # ONLY SEEMS TESTED
            .read_buffer(json, reader, path, kind) # ONLY SEEMS TESTED
        } else if (kind == "index") { # ONLY SEEMS TESTED
            .read_indices(.read_inline(json, path, kind), path) # ONLY SEEMS TESTED
        } else { # ONLY SEEMS TESTED
            .read_inline(json, path, .inline_kind(kind, .is_int32_json(json))) # ONLY SEEMS TESTED
        }
    }
}

# The kind to read an inline array of the elements of a `kind` as: integers if they are numbers (or numbers or
# strings) which are all integers that fit in an `int32` (`is_int32`), as every language reads them.
.inline_kind <- function(kind, is_int32) {
    if (kind %in% c("number", "number_or_string") && is_int32) "integer" else kind
}

# Whether parsed JSON is an array of integers which fit in an `int32`. `jsonlite` parses each of them into an integer,
# except -2^31, which R's integers can't hold.
.is_int32_json <- function(json) {
    .is_json_array(json) && all(vapply(json, function(element) {
        is.integer(element) || identical(element, -2^31)
    }, logical(1)))
}

.read_typed_logicals <- .read_bufferable("boolean")
.read_typed_integers <- .read_bufferable("integer")
.read_typed_doubles <- .read_bufferable("number")
.read_typed_strings <- .read_bufferable("string")
.read_typed_indices <- .read_bufferable("index")
.read_typed_numbers_or_strings <- .read_bufferable("number_or_string")

# The maker of readers of matrices of the elements of a `kind` (a name of `.element_dtypes`), given either inline or as
# a reference to a binary buffer.
.read_bufferable_matrix <- function(kind) {
    function(json, reader, path) { # ONLY SEEMS TESTED
        if (.is_json_object(json)) { # ONLY SEEMS TESTED
            .read_matrix_buffer(json, reader, path, kind) # ONLY SEEMS TESTED
        } else { # ONLY SEEMS TESTED
            is_int32 <- .is_json_array(json) && all(vapply(json, .is_int32_json, logical(1)))
            .read_inline_matrix(json, path, .inline_kind(kind, is_int32)) # ONLY SEEMS TESTED
        }
    }
}

.read_typed_matrix_logicals <- .read_bufferable_matrix("boolean")
.read_typed_matrix_integers <- .read_bufferable_matrix("integer")
.read_typed_matrix_doubles <- .read_bufferable_matrix("number")
.read_typed_matrix_strings <- .read_bufferable_matrix("string")
.read_typed_matrix_numbers_or_strings <- .read_bufferable_matrix("number_or_string")

# The maker of readers of matrices of the elements of a `kind`, which are only given inline.
.read_rows <- function(kind) {
    function(json, reader, path) { # ONLY SEEMS TESTED
        .read_inline_matrix(json, path, kind) # ONLY SEEMS TESTED
    }
}

# An inline matrix of the elements of a `kind`: a non-empty list of rows of the same length, each read as an inline
# vector (see `.read_inline`). A matrix of numbers or strings is all numbers or all strings, as its first element is.
.read_inline_matrix <- function(json, path, kind) {
    if (!.is_json_array(json)) {
        .fail(path, "expected an array")
    }
    if (length(json) == 0) {
        .fail(path, "is empty")
    }
    is_either <- kind == "number_or_string"
    if (is_either) {
        kind <- .settled_kind(json[[1]], .element_path(path, 1))
    }
    rows <- lapply(seq_along(json), function(index) {
        row_path <- .element_path(path, index)
        row <- .read_inline(json[[index]], row_path, kind, is_either)
        if (length(row) != length(json[[1]])) {
            .fail(row_path, paste0("has ", length(row), " elements, but the first row has ", length(json[[1]])))
        }
        row
    })
    elements <- matrix(unlist(rows), nrow = length(rows), byrow = TRUE)
    # An `int32` R can't hold makes its row a vector of doubles, with the dtype `int32`, and so the whole matrix.
    attr(elements, "somegraphs_dtype") <- unique(unlist(lapply(rows, attr, which = "somegraphs_dtype")))
    elements
}

# An inline vector of the elements of a `kind`, which has no dtype, and isn't empty. Its integers (and indices) must
# fit in an `int32`, and its numbers in a `float32`, as they are written by default. An `int32` R can't hold (-2^31)
# makes the vector a vector of doubles, with the dtype `int32`. A vector of numbers or strings is all numbers or all
# strings, as its first element is. If `is_either`, the `kind` is already settled this way, and each element must be
# a number or a string.
.read_inline <- function(json, path, kind, is_either = FALSE) {
    if (kind == "number_or_string") {
        kind <- .settled_kind(json, path)
        is_either <- TRUE
    }
    if (kind == "boolean") {
        return(.read_vector(.read_bool, logical(1), FALSE)(json, NULL, path))
    }
    if (kind == "string") {
        return(.read_vector(.either_element(.read_str, is_either), character(1), FALSE)(json, NULL, path))
    }
    read_element <- .either_element(if (kind == "number") .read_number else .read_whole, is_either)
    values <- .read_vector(read_element, double(1), FALSE)(json, NULL, path)
    # Fails unless the values fit the default dtype.
    .buffer_bytes(values, if (kind == "number") "float32" else "int32", path)
    if (kind == "number") {
        values
    } else if (all(values > -2^31)) {
        as.integer(values)
    } else {
        structure(values, somegraphs_dtype = "int32")
    }
}

# The kind of an inline array (at the `path`) of numbers or strings: that of its first element. An array which is
# empty, or isn't an array, is read as numbers, which fails.
.settled_kind <- function(json, path) {
    if (!.is_json_array(json) || length(json) == 0) {
        return("number")
    }
    first <- json[[1]]
    if (is.character(first) && length(first) == 1) {
        "string"
    } else if (is.numeric(first) && length(first) == 1) {
        "number"
    } else {
        .fail(.element_path(path, 1), "expected a number or a string")
    }
}

# The reader of an element of an inline array, which first fails unless the element is a number or a string, if
# `is_either`.
.either_element <- function(read_element, is_either) {
    if (!is_either) {
        return(read_element)
    }
    function(json, reader, path) {
        if (!(is.character(json) || is.numeric(json)) || length(json) != 1) {
            .fail(path, "expected a number or a string")
        }
        read_element(json, reader, path)
    }
}

# A whole number, beyond the range of R's integers too.
.read_whole <- function(json, reader, path) {
    if (!is.numeric(json) || length(json) != 1 || !.is_whole_number(json)) {
        .fail(path, "expected an integer")
    }
    as.double(json)
}

# The 1-based indices of the 0-based ones (an integer vector, or a vector of doubles beyond R's integers), keeping
# their dtype.
.read_indices <- function(values, path) {
    negative <- which(values < 0)
    if (length(negative) > 0) {
        .fail(.element_path(path, negative[1]), "expected a (0-based) index")
    }
    dtype <- attr(values, "somegraphs_dtype", exact = TRUE)
    if (is.integer(values) && any(values == .Machine$integer.max)) {
        values <- as.double(values)
    }
    values <- values + 1L
    attr(values, "somegraphs_dtype") <- dtype
    values
}

# The index and the base of a buffer reference, which has only the `keys` (`$buffer`, and maybe `base`), and refers to
# a buffer of the elements of a `kind`, of a matrix if `is_matrix` and of a vector otherwise.
.read_reference <- function(json, reader, path, keys, kind, is_matrix) {
    for (key in names(json)) {
        if (!(key %in% keys)) {
            .fail(.field_path(path, key), "is not a field")
        }
    }
    if (!("$buffer" %in% names(json))) {
        .fail(.field_path(path, "$buffer"), "is missing")
    }
    index <- .read_int(json[["$buffer"]], reader, .field_path(path, "$buffer"))
    base <- if ("base" %in% names(json)) json["base"][[1]] else 0
    if (!is.numeric(base) || length(base) != 1 || !(base %in% c(0, 1))) {
        text <- jsonlite::toJSON(base, auto_unbox = TRUE, null = "null")
        .fail(.field_path(path, "base"), paste0("is not a base (0 or 1): ", text))
    }
    if (index < 0 || index >= length(reader$buffers)) {
        .fail(path, paste0("refers to the buffer ", index, ", but there are only ", length(reader$buffers)))
    }
    description <- reader$descriptions[[index + 1]]
    if (is.null(description$layout) == is_matrix) {
        rank <- if (is_matrix) "vector" else "matrix"
        .fail(path, paste0("refers to the buffer ", index, ", which is a ", rank))
    }
    if (!(description$dtype %in% .element_dtypes[[kind]])) {
        .fail(path, paste0("is not a dtype of ", .element_names[[kind]], ": \"", description$dtype, "\""))
    }
    list(index = index, base = base)
}

# The matrix of a buffer reference, of the elements of a `kind`, with its dtype as an attribute.
.read_matrix_buffer <- function(json, reader, path, kind) {
    index <- .read_reference(json, reader, path, "$buffer", kind, TRUE)$index
    description <- reader$descriptions[[index + 1]]
    elements <- .shaped_values(.decoded_buffer(reader, index, path), description)
    attr(elements, "somegraphs_dtype") <- description$dtype
    elements
}

# The values of a buffer, shaped as its description says: a vector, or a matrix in its layout.
.shaped_values <- function(values, description) {
    if (is.null(description$layout)) {
        values
    } else if (description$layout == "column_major") {
        matrix(values, description$rows, description$columns)
    } else {
        t(matrix(values, description$columns, description$rows))
    }
}

# The values of a buffer reference, of the elements of a `kind`, with their dtype as an attribute. Indices are 1-based.
# References which read a buffer the same way share its values.
.read_buffer <- function(json, reader, path, kind) {
    keys <- if (kind == "index") c("$buffer", "base") else "$buffer"
    reference <- .read_reference(json, reader, path, keys, kind, FALSE)
    index <- reference$index
    base <- reference$base
    values <- .decoded_buffer(reader, index, path)
    if (kind != "index") {
        return(values)
    }
    if (base == 0) {
        if (is.null(reader$shifted[[index + 1]])) {
            reader$shifted[[index + 1]] <- .read_indices(values, path)
        }
        return(reader$shifted[[index + 1]])
    }
    below <- which(values < 1)
    if (length(below) > 0) {
        .fail(.element_path(path, below[1]), "expected a (1-based) index")
    }
    values
}

# The values of a buffer, with their dtype as an attribute, decoded when it's first referenced (at the `path`). Its
# numbers must be finite.
.decoded_buffer <- function(reader, index, path) {
    if (is.null(reader$decoded[[index + 1]])) {
        description <- reader$descriptions[[index + 1]]
        bytes <- reader$buffers[[index + 1]]
        values <- if (description$dtype == "string") {
            .read_strings(bytes, description$length, index, path)
        } else {
            .read_fixed(bytes, description$dtype, description$length, index, path)
        }
        if (description$dtype %in% c("float32", "float64") && !all(is.finite(values))) {
            .check_finite(.shaped_values(values, description), path)
        }
        attr(values, "somegraphs_dtype") <- description$dtype
        reader$decoded[[index + 1]] <- values
    }
    reader$decoded[[index + 1]]
}

# The strings of a buffer: UTF-8, with a NUL after each.
.read_strings <- function(bytes, n_values, index, path) {
    if (length(bytes) > 0 && bytes[[length(bytes)]] != as.raw(0)) {
        .fail(path, paste0("the buffer ", index, " doesn't end with a NUL"))
    }
    n_strings <- sum(bytes == as.raw(0))
    if (n_strings != n_values) {
        .fail(path, paste0("the buffer ", index, " has ", n_strings, " strings, but the length is ", n_values))
    }
    strings <- readBin(bytes, "character", n = n_values)
    if (!all(validUTF8(strings))) {
        .fail(path, paste0("the buffer ", index, " isn't UTF-8"))
    }
    Encoding(strings) <- "UTF-8"
    strings
}

# The values of a buffer of a dtype of a fixed size: doubles for `float32`, `float64` and `uint32`, logicals for
# `bool`, and integers for the other integer dtypes.
.read_fixed <- function(bytes, dtype, n_values, index, path) {
    size <- .dtype_sizes[[dtype]]
    if (length(bytes) != size * n_values) {
        .fail(path, paste0(
            "the buffer ", index, " has ", length(bytes), " bytes, but ", n_values, " ", dtype, " elements need ",
            size * n_values
        ))
    }
    if (dtype %in% c("float32", "float64")) {
        return(readBin(bytes, "double", n = n_values, size = size, endian = "little"))
    }
    if (dtype == "bool") {
        values <- as.integer(bytes)
        invalid <- which(values > 1)
        if (length(invalid) > 0) {
            .fail(.element_path(path, invalid[1]), paste0("expected a bool byte (0 or 1): ", values[[invalid[1]]]))
        }
        return(values == 1)
    }
    is_signed <- startsWith(dtype, "int")
    if (size < 4) {
        return(readBin(bytes, "integer", n = n_values, size = size, signed = is_signed, endian = "little"))
    }
    words <- .uint32_values(readBin(bytes, "integer", n = n_values, size = 4, endian = "little"))
    if (!is_signed) {
        return(words)
    }
    values <- .signed_values(words)
    if (all(values > -2^31)) as.integer(values) else values
}

# The unsigned values (as doubles) of the 32 bits of R integers, whose `NA_integer_` has the bits of 2^31.
.uint32_values <- function(bits) {
    values <- as.double(bits)
    values[is.na(bits)] <- -2^31
    is_negative <- values < 0
    values[is_negative] <- values[is_negative] + 2^32
    values
}

# The signed values (as doubles) of unsigned 32 bits values, in two's complement.
.signed_values <- function(values) {
    is_negative <- values >= 2^31
    values[is_negative] <- values[is_negative] - 2^32
    values
}

.read_tree <- function(json, reader, path) {
    .read_object(json, path, c("lefts", "rights", "heights", "sizes", "order", "linkage"), NULL)
    lefts <- .read_vector(.read_int, integer(1))(json[["lefts"]], reader, .field_path(path, "lefts"))
    rights <- .read_vector(.read_int, integer(1))(json[["rights"]], reader, .field_path(path, "rights"))
    heights <- .read_vector(.read_number, double(1))(json[["heights"]], reader, .field_path(path, "heights"))
    sizes <- .read_vector(.read_int, integer(1))(json[["sizes"]], reader, .field_path(path, "sizes"))
    order <- .read_vector(.read_index, integer(1))(json[["order"]], reader, .field_path(path, "order"))
    linkage <- .read_str(json[["linkage"]], reader, .field_path(path, "linkage"))
    .check_tree(lefts, rights, heights, sizes, order - 1L, path)
    n_leaves <- length(order)
    hclust_node <- function(node) if (node < n_leaves) -(node + 1L) else node - n_leaves + 1L
    merge <- matrix(c(vapply(lefts, hclust_node, integer(1)), vapply(rights, hclust_node, integer(1))), ncol = 2)
    structure(list(merge = merge, height = heights, order = order, method = linkage), class = "hclust")
}
