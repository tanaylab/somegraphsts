# The lines marked ONLY SEEMS TESTED are in closures which a factory makes while the file is sourced. covr never counts
# these lines, though the tests run them.

# How to write each struct to the wire and read it back, by the name of the struct: its `kind` (or `NULL` for a struct
# which isn't a union member), and a `write` and a `read` function per field.
.struct_wire <- list()

# The leaves of each union, by the name of the union.
.union_members <- list()

#' Convert a value of a type of the schema to its wire form.
#'
#' The wire form is JSON text, and the binary buffers it refers to. Each numeric vector which may be a buffer is a raw
#' vector of little-endian float32 values. Indices become 0-based, and trees become the SciPy linkage layout. This
#' fails, naming the path (starting with \code{name}), for a value which can't be on the wire, such as a non-finite
#' number, an invalid tree, or a field of the wrong type.
#'
#' @param value A struct of the schema.
#' @param name The name of the value in the paths of the errors.
#' @return A list of the \code{json} text and the \code{buffers} (a list of raw vectors).
#' @export
to_wire <- function(value, name = "value") {
    writer <- new.env()
    writer$buffers <- list()
    wire <- .write_struct(value, writer, name)
    json <- jsonlite::toJSON(wire, auto_unbox = TRUE, null = "null", na = "null", digits = I(17))
    list(json = as.character(json), buffers = writer$buffers)
}

#' Build a value of a type of the schema from its wire form.
#'
#' Indices become 1-based, and trees become \code{hclust}. This fails, naming the path (starting with \code{name}), for
#' anything which doesn't fit the type, and if a buffer isn't referenced.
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
    parsed <- jsonlite::fromJSON(json, simplifyVector = FALSE)
    read <- if (type_name %in% names(.union_members)) .read_union(type_name) else .read_struct(type_name)
    value <- read(parsed, reader, name)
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

.write_buffer <- function(value, writer, path) {
    writer$buffers[[length(writer$buffers) + 1]] <- writeBin(as.double(value), raw(), size = 4, endian = "little")
    list(`$buffer` = length(writer$buffers) - 1, dtype = "float32", length = length(value))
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
    if (!is.numeric(json) || length(json) != 1 || !.is_whole(json)) {
        .fail(path, "expected an integer")
    }
    as.integer(json)
}

.read_number <- function(json, reader, path) {
    if (!is.numeric(json) || length(json) != 1) {
        .fail(path, "expected a number")
    }
    as.double(json)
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

# A numeric vector, given either inline or as a reference to a binary buffer.
.read_bufferable <- function(json, reader, path) {
    if (.is_json_object(json)) {
        .read_buffer(json, reader, path)
    } else {
        .read_vector(.read_number, double(1))(json, reader, path)
    }
}

.read_buffer <- function(json, reader, path) {
    .read_object(json, path, c("$buffer", "dtype", "length"), NULL)
    index <- .read_int(json[["$buffer"]], reader, .field_path(path, "$buffer"))
    dtype <- .read_str(json[["dtype"]], reader, .field_path(path, "dtype"))
    n_values <- .read_int(json[["length"]], reader, .field_path(path, "length"))
    if (dtype != "float32") {
        .fail(.field_path(path, "dtype"), "expected \"float32\"")
    }
    if (index < 0 || index >= length(reader$buffers)) {
        .fail(path, paste0("refers to the buffer ", index, ", but there are only ", length(reader$buffers)))
    }
    bytes <- reader$buffers[[index + 1]]
    if (n_values < 0 || length(bytes) != 4 * n_values) {
        n_bytes <- 4 * n_values
        .fail(path, paste0(
            "the buffer ", index, " has ", length(bytes), " bytes, but ", n_values, " float32 elements need ", n_bytes
        ))
    }
    reader$is_referenced[[index + 1]] <- TRUE
    readBin(bytes, "double", n = n_values, size = 4, endian = "little")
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
