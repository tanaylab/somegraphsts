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
#' \code{{"version": ..., "value": ...}}, whose \code{version} is \code{schema_version}. Indices become 0-based, and
#' trees become the SciPy linkage layout. This fails, naming the path (starting with \code{name}), for a value which
#' can't be on the wire, such as a non-finite number, an invalid tree, or a field of the wrong type.
#'
#' Each non-empty vector which may be a buffer is written as one: a raw vector of its little-endian values, whose
#' \code{dtype} the JSON gives. R has fewer types than the wire, so the \code{dtype} comes from the vector's type: a
#' \code{double} is written as \code{"float32"}, an \code{integer} as \code{"int32"}, a \code{logical} as \code{"bool"}
#' (a byte of 0 or 1), and a \code{character} as \code{"string"} (UTF-8, with a NUL after each string). A
#' \code{"dtype"} attribute of the vector overrides this, e.g. \code{attr(values, "dtype") <- "float64"}. It must be a
#' dtype of the field's elements: \code{"float32"}, \code{"float64"}, \code{"int8"}, \code{"int16"}, \code{"int32"},
#' \code{"int64"}, \code{"uint8"}, \code{"uint16"}, \code{"uint32"} or \code{"uint64"} for numbers, one of the integer
#' dtypes for integers and indices, \code{"bool"} for logicals, and \code{"string"} for strings. A value which doesn't
#' fit the dtype (e.g. a fraction for \code{"int8"}, or a number too large for \code{"float32"}) fails. \code{from_wire}
#' sets this attribute, so a value read from the wire is written back with the same dtype. R operations which drop
#' attributes (such as \code{c()}) fall back to the defaults.
#'
#' @param value A struct of the schema.
#' @param name The name of the value in the paths of the errors.
#' @return A list of the \code{json} text and the \code{buffers} (a list of raw vectors).
#' @export
to_wire <- function(value, name = "value") {
    writer <- new.env()
    writer$buffers <- list()
    wire <- list(version = schema_version, value = .write_struct(value, writer, name))
    json <- jsonlite::toJSON(wire, auto_unbox = TRUE, null = "null", na = "null", digits = I(17))
    list(json = as.character(json), buffers = writer$buffers)
}

#' Build a value of a type of the schema from its wire form.
#'
#' The JSON is an envelope, \code{{"version": ..., "value": ...}}, whose \code{version} must be \code{schema_version}.
#' Indices become 1-based, and trees become \code{hclust}. A vector sent as a buffer has a \code{"dtype"} attribute,
#' which \code{to_wire} uses to write it back (see \code{to_wire}). R holds the elements of a \code{"float32"},
#' \code{"float64"}, \code{"int64"}, \code{"uint32"} or \code{"uint64"} buffer as doubles (which are exact up to
#' \eqn{2^{53}}), those of the other integer dtypes as integers, those of a \code{"bool"} buffer as logicals, and those
#' of a \code{"string"} buffer as characters. A vector sent inline (as a JSON array) has no \code{"dtype"} attribute.
#' This fails, naming the path (starting with \code{name}), for anything which doesn't fit the type, and if a buffer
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
    reader <- new.env()
    reader$buffers <- buffers
    reader$is_referenced <- rep(FALSE, length(buffers))
    envelope <- jsonlite::fromJSON(json, simplifyVector = FALSE)
    if (!.is_json_object(envelope) || !setequal(names(envelope), c("version", "value")) || length(envelope) != 2) {
        .fail(name, "expected {version, value}")
    }
    if (!identical(envelope$version, schema_version)) {
        version <- jsonlite::toJSON(envelope$version, auto_unbox = TRUE, null = "null")
        .fail(name, paste0("has the schema version ", version, ", not \"", schema_version, "\""))
    }
    read <- if (type_name %in% names(.union_members)) .read_union(type_name) else .read_struct(type_name)
    value <- read(envelope$value, reader, name)
    unreferenced <- which(!reader$is_referenced)
    if (length(unreferenced) > 0) {
        .fail(name, paste0("the buffer ", unreferenced[1] - 1, " isn't referenced"))
    }
    value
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

.write_numbers <- function(value, writer, path) {
    invalid <- which(!is.na(value) & !is.finite(value))
    if (length(invalid) > 0) {
        .fail(.element_path(path, invalid[1]), paste0("is not finite: ", format(value[[invalid[1]]])))
    }
    I(value)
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

# The dtype a vector is written as, by its type, unless its "dtype" attribute says otherwise.
.default_dtypes <- list(double = "float32", integer = "int32", logical = "bool", character = "string")

# The size in bytes of an element of each dtype (except `string`).
.dtype_sizes <- list(
    float32 = 4, float64 = 8, int8 = 1, int16 = 2, int32 = 4, int64 = 8, uint8 = 1, uint16 = 2, uint32 = 4, uint64 = 8,
    bool = 1
)

# The range of the values of each integer dtype: its least value, and the least value beyond it.
.integer_ranges <- list(
    int8 = c(-2^7, 2^7), int16 = c(-2^15, 2^15), int32 = c(-2^31, 2^31), int64 = c(-2^63, 2^63),
    uint8 = c(0, 2^8), uint16 = c(0, 2^16), uint32 = c(0, 2^32), uint64 = c(0, 2^64)
)

# A vector which may be a buffer, which is written as one unless it is empty.
.write_buffer <- function(value, writer, path) {
    if (length(value) == 0) {
        return(I(as.vector(value)))
    }
    dtype <- attr(value, "dtype", exact = TRUE)
    if (is.null(dtype)) {
        dtype <- .default_dtypes[[typeof(value)]]
    }
    writer$buffers[[length(writer$buffers) + 1]] <- .buffer_bytes(as.vector(value), dtype, path)
    list(`$buffer` = length(writer$buffers) - 1, dtype = dtype, length = length(value))
}

.write_index_buffer <- function(value, writer, path) {
    .write_buffer(value - 1L, writer, path)
}

# The bytes of the buffer of the values of a vector, as elements of a dtype.
.buffer_bytes <- function(values, dtype, path) {
    if (dtype == "string") {
        return(writeBin(enc2utf8(values), raw()))
    }
    if (dtype == "bool") {
        return(writeBin(as.integer(values), raw(), size = 1))
    }
    if (dtype %in% c("float32", "float64")) {
        size <- .dtype_sizes[[dtype]]
        bytes <- writeBin(as.double(values), raw(), size = size, endian = "little")
        written <- readBin(bytes, "double", length(values), size, endian = "little")
        overflows <- which(is.finite(values) & !is.finite(written))
        if (length(overflows) > 0) {
            .fail(.element_path(path, overflows[1]), paste0("does not fit in a ", dtype))
        }
        return(bytes)
    }
    range <- .integer_ranges[[dtype]]
    misfits <- which(!(.is_whole_number(values) & values >= range[1] & values < range[2]))
    if (length(misfits) > 0) {
        article <- if (startsWith(dtype, "u")) "a" else "an"
        .fail(.element_path(path, misfits[1]), paste0("does not fit in ", article, " ", dtype))
    }
    size <- .dtype_sizes[[dtype]]
    if (size < 8) {
        return(writeBin(.int32_bits(values), raw(), size = min(size, 4), endian = "little"))
    }
    # Each 64-bit element is its low and its high 32 bits, as little-endian halves.
    high <- floor(values / 2^32)
    low <- writeBin(.int32_bits(values - high * 2^32), raw(), size = 4, endian = "little")
    high <- writeBin(.int32_bits(high), raw(), size = 4, endian = "little")
    c(rbind(matrix(low, nrow = 4), matrix(high, nrow = 4)))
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
    heights <- .write_numbers(as.double(value[["height"]]), writer, .field_path(path, "height"))
    order <- as.integer(order) - 1L
    .check_tree(lefts, rights, heights, sizes, order, path)
    list(
        lefts = I(lefts),
        rights = I(rights),
        heights = heights,
        sizes = I(sizes),
        order = I(order),
        linkage = value[["method"]]
    )
}

# Fail unless a tree in SciPy's linkage layout (with 0-based nodes and leaves) is valid: each merge joins two earlier
# nodes which no other merge joins, its size is the number of leaves under it, and the order is a permutation of the
# leaves.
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
}

# Whether parsed JSON is an object (which `jsonlite` parses into a named list, possibly with no names).
.is_json_object <- function(json) {
    is.list(json) && !is.null(names(json))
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
# `read_element`.
.read_vector <- function(read_element, prototype) {
    function(json, reader, path) {
        if (!is.list(json) || !is.null(names(json))) {
            .fail(path, "expected an array")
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
    string = "strings"
)

# The maker of readers of vectors of the elements of a `kind` (a name of `.element_dtypes`), given either inline or as
# a reference to a binary buffer.
.read_bufferable <- function(kind) {
    function(json, reader, path) { # ONLY SEEMS TESTED
        values <- if (.is_json_object(json)) { # ONLY SEEMS TESTED
            .read_buffer(json, reader, path, kind) # ONLY SEEMS TESTED
        } else { # ONLY SEEMS TESTED
            .read_inline(json, path, kind) # ONLY SEEMS TESTED
        }
        if (kind == "index") .read_indices(values, path) else values # ONLY SEEMS TESTED
    }
}

.read_typed_logicals <- .read_bufferable("boolean")
.read_typed_integers <- .read_bufferable("integer")
.read_typed_doubles <- .read_bufferable("number")
.read_typed_strings <- .read_bufferable("string")
.read_typed_indices <- .read_bufferable("index")

# An inline vector of the elements of a `kind`, which has no dtype. Its integers (and indices) must fit in an `int32`,
# and its numbers in a `float32`, as they are written by default. An `int32` R can't hold (-2^31) makes the vector a
# vector of doubles, with the dtype `int32`.
.read_inline <- function(json, path, kind) {
    if (kind == "boolean") {
        return(.read_vector(.read_bool, logical(1))(json, NULL, path))
    }
    if (kind == "string") {
        return(.read_vector(.read_str, character(1))(json, NULL, path))
    }
    values <- .read_vector(if (kind == "number") .read_number else .read_whole, double(1))(json, NULL, path)
    # Fails unless the values fit the default dtype.
    .buffer_bytes(values, if (kind == "number") "float32" else "int32", path)
    if (kind == "number") {
        values
    } else if (all(values > -2^31)) {
        as.integer(values)
    } else {
        structure(values, dtype = "int32")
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
    dtype <- attr(values, "dtype", exact = TRUE)
    if (is.integer(values) && any(values == .Machine$integer.max)) {
        values <- as.double(values)
    }
    values <- values + 1L
    attr(values, "dtype") <- dtype
    values
}

# The values of a buffer reference, of the elements of a `kind`, with their dtype as an attribute.
.read_buffer <- function(json, reader, path, kind) {
    .read_object(json, path, c("$buffer", "dtype", "length"), NULL)
    index <- .read_int(json[["$buffer"]], reader, .field_path(path, "$buffer"))
    dtype <- .read_str(json[["dtype"]], reader, .field_path(path, "dtype"))
    n_values <- .read_int(json[["length"]], reader, .field_path(path, "length"))
    if (!(dtype %in% .element_dtypes[[kind]])) {
        .fail(.field_path(path, "dtype"), paste0("is not a dtype of ", .element_names[[kind]], ": \"", dtype, "\""))
    }
    if (index < 0 || index >= length(reader$buffers)) {
        .fail(path, paste0("refers to the buffer ", index, ", but there are only ", length(reader$buffers)))
    }
    bytes <- reader$buffers[[index + 1]]
    values <- if (dtype == "string") {
        .read_strings(bytes, n_values, index, path)
    } else {
        .read_fixed(bytes, dtype, n_values, index, path)
    }
    reader$is_referenced[[index + 1]] <- TRUE
    attr(values, "dtype") <- dtype
    values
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

# The values of a buffer of a dtype of a fixed size: doubles for `float32`, `float64`, `int64`, `uint32` and `uint64`,
# logicals for `bool`, and integers for the other integer dtypes.
.read_fixed <- function(bytes, dtype, n_values, index, path) {
    size <- .dtype_sizes[[dtype]]
    if (n_values < 0 || length(bytes) != size * n_values) {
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
    words <- .uint32_values(readBin(bytes, "integer", n = n_values * size / 4, size = 4, endian = "little"))
    if (size == 4) {
        if (!is_signed) {
            return(words)
        }
        values <- .signed_values(words)
        return(if (all(values > -2^31)) as.integer(values) else values)
    }
    high <- words[c(FALSE, TRUE)]
    (if (is_signed) .signed_values(high) else high) * 2^32 + words[c(TRUE, FALSE)]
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
