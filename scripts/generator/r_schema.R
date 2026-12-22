# The lines marked ONLY SEEMS TESTED are in closures which a factory makes while the file is sourced. covr never counts
# these lines, though the tests run them.

# The checks of the fields of each struct, by the name of the struct. Each is a named list of a function per field,
# which takes the value and its path, and returns the value as the struct holds it (or fails).
.struct_fields <- list()

#' Set a field of a struct of the schema.
#'
#' The value is checked, and a shorthand is converted. This fails, naming the field, if \code{name} isn't a field of
#' the struct, or if the value has the wrong type. A union has no constructor, so it can't be built.
#'
#' @param x The struct.
#' @param name The name of the field.
#' @param value The new value of the field.
#' @return The struct, with the new value of the field.
#' @export
`$<-.SchemaStruct` <- function(x, name, value) {
    .set_field(x, name, value)
}

#' @rdname cash-set-.SchemaStruct
#' @param i The name of the field.
#' @export
`[[<-.SchemaStruct` <- function(x, i, value) {
    .set_field(x, i, value)
}

#' @rdname cash-set-.SchemaStruct
#' @export
`[<-.SchemaStruct` <- function(x, i, value) {
    stop(class(x)[1], ": set one field at a time, with $", call. = FALSE)
}

# Set a field of a struct, after checking and converting its value. A `NULL` value is kept, rather than dropping the
# field as a plain list would.
.set_field <- function(x, name, value) {
    struct_name <- class(x)[1]
    checks <- .struct_fields[[struct_name]]
    if (!is.character(name) || length(name) != 1 || !(name %in% names(checks))) {
        .fail(paste0(struct_name, "$", paste(name, collapse = ", ")), "is not a field")
    }
    path <- paste0(struct_name, "$", name)
    value <- checks[[name]](value, path)
    classes <- class(x)
    x <- unclass(x)
    x[name] <- list(value)
    class(x) <- classes
    x
}

# A new struct, with the classes of its struct, its unions and `SchemaStruct`, and each field set to its value.
.new_struct <- function(classes, values) {
    struct <- structure(list(), class = classes)
    for (name in names(values)) {
        struct <- .set_field(struct, name, values[[name]])
    }
    struct
}

.fail <- function(path, message) {
    stop(paste0(path, ": ", message), call. = FALSE)
}

.type_fail <- function(path, expected, value) {
    .fail(path, paste0("expected ", expected, ", got ", .describe(value)))
}

# A short description of a value, for an error.
.describe <- function(value) {
    if (is.null(value)) {
        "NULL"
    } else if (is.atomic(value) && length(value) == 1) {
        paste0(class(value)[1], ": ", format(value))
    } else {
        paste0(class(value)[1], " of length ", length(value))
    }
}

# The path of an element of a vector or a list. Consecutive indices share the brackets, as in `matrix[1, 2]`.
.element_path <- function(path, index) {
    if (endsWith(path, "]")) {
        paste0(substr(path, 1, nchar(path) - 1), ", ", index, "]")
    } else {
        paste0(path, "[", index, "]")
    }
}

# Whether each of the values is missing: an `NA`. A NaN is a number, so it isn't missing. The writer rejects it.
.is_missing <- function(values) {
    if (is.double(values)) is.na(values) & !is.nan(values) else is.na(values)
}

.is_scalar <- function(value) {
    is.atomic(value) && is.null(dim(value)) && length(value) == 1 && !.is_missing(value)
}

.is_whole <- function(values) {
    is.finite(values) & values == round(values) & abs(values) <= .Machine$integer.max
}

.is_logical_scalar <- function(value) {
    is.logical(value) && .is_scalar(value)
}

# Whether a value is a whole number (even one beyond R's integer range).
.is_integer_scalar <- function(value) {
    is.numeric(value) && .is_scalar(value) && .is_whole_number(value)
}

.is_number_scalar <- function(value) {
    is.numeric(value) && .is_scalar(value)
}

.is_string_scalar <- function(value) {
    is.character(value) && .is_scalar(value)
}

.check_bool <- function(value, path) {
    if (!.is_logical_scalar(value)) {
        .type_fail(path, "a logical", value)
    }
    unname(value)
}

.check_int <- function(value, path) {
    if (!.is_integer_scalar(value)) {
        .type_fail(path, "an integer", value)
    }
    if (!.is_in_integer_range(value)) {
        .type_fail(path, "an integer within R's integer range", value)
    }
    as.integer(value)
}

# Whether each of the values is in the range of R's integers (which excludes -2^31, R's `NA_integer_`).
.is_in_integer_range <- function(values) {
    abs(values) <= .Machine$integer.max
}

.check_float <- function(value, path) {
    if (!.is_number_scalar(value)) {
        .type_fail(path, "a number", value)
    }
    if (!.is_in_float32_range(value)) {
        .type_fail(path, "a number which fits in a float32", value)
    }
    as.double(value)
}

# Whether each of the values isn't too large for a float32, which would round it to an infinity. Infinities and NaNs
# aren't checked here.
.is_in_float32_range <- function(values) {
    !is.finite(values) | abs(values) < 2^128 - 2^103
}

# A factor as a character vector (or matrix) of its values, with its `names`, `dim` and `dimnames`, and any other value
# as it is.
.as_strings <- function(value) {
    if (!is.factor(value)) {
        return(value)
    }
    strings <- as.character(value)
    if (is.null(dim(value))) {
        names(strings) <- names(value)
    } else {
        dim(strings) <- dim(value)
        dimnames(strings) <- dimnames(value)
    }
    strings
}

.check_str <- function(value, path) {
    value <- .as_strings(value)
    if (!.is_string_scalar(value)) {
        .type_fail(path, "a string", value)
    }
    unname(value)
}

.check_index <- function(value, path) {
    if (!.is_integer_scalar(value) || value < 1) {
        .type_fail(path, "a (1-based) index", value)
    }
    if (!.is_in_integer_range(value)) {
        .type_fail(path, "a (1-based) index within R's integer range", value)
    }
    as.integer(value)
}

# The check of an enum, whose value is one of the `values`.
.check_enum <- function(values) {
    expected <- paste0("one of ", paste0("\"", values, "\"", collapse = ", ")) # ONLY SEEMS TESTED
    function(value, path) { # ONLY SEEMS TESTED
        value <- .as_strings(value) # ONLY SEEMS TESTED
        if (!.is_string_scalar(value) || !(value %in% values)) { # ONLY SEEMS TESTED
            .type_fail(path, expected, value) # ONLY SEEMS TESTED
        }
        unname(value) # ONLY SEEMS TESTED
    }
}

# The check of a value which inherits a class.
.check_instance <- function(class_name) {
    function(value, path) {
        if (!inherits(value, class_name)) {
            .type_fail(path, paste0("a ", class_name), value)
        }
        value
    }
}

# The check of a value which may be `NULL`.
.check_maybe <- function(check_value) {
    function(value, path) { # ONLY SEEMS TESTED
        if (is.null(value)) NULL else check_value(value, path) # ONLY SEEMS TESTED
    }
}

# The maker of checks of atomic vectors, whose type is `vector_type` and whose elements are each a `what`. The
# vector's type is `is_type`, each of its elements is `is_valid`, and the vector is held as `convert` returns it. An
# `NA` element is null, which only a vector of nullable elements may hold. An all-`NA` logical vector (such as
# `c(NA, NA)`) is accepted as any type. A factor is accepted as a character vector of its values.
.check_vector <- function(vector_type, what, is_type, is_valid, convert) {
    function(is_nullable) { # ONLY SEEMS TESTED
        function(value, path) { # ONLY SEEMS TESTED
            if (vector_type == "character") { # ONLY SEEMS TESTED
                value <- .as_strings(value) # ONLY SEEMS TESTED
            }
            if (!is.atomic(value) || !is.null(dim(value)) || is.null(value)) { # ONLY SEEMS TESTED
                .type_fail(path, paste0("a ", vector_type, " vector"), value) # ONLY SEEMS TESTED
            }
            is_missing <- .is_missing(value) # ONLY SEEMS TESTED
            if (!is_type(value) && !(is.logical(value) && all(is_missing))) { # ONLY SEEMS TESTED
                .type_fail(path, paste0("a ", vector_type, " vector"), value) # ONLY SEEMS TESTED
            }
            is_invalid <- !is_valid(value) # ONLY SEEMS TESTED
            is_invalid <- if (is_nullable) is_invalid & !is_missing else is_invalid | is_missing # ONLY SEEMS TESTED
            invalid <- which(is_invalid) # ONLY SEEMS TESTED
            if (length(invalid) > 0) { # ONLY SEEMS TESTED
                .type_fail(.element_path(path, invalid[1]), what, value[[invalid[1]]]) # ONLY SEEMS TESTED
            }
            convert(unname(value)) # ONLY SEEMS TESTED
        }
    }
}

# Each of the values is valid.
.is_any <- function(values) {
    rep(TRUE, length(values))
}

.is_index <- function(values) {
    .is_whole(values) & values >= 1
}

.check_logicals <- .check_vector("logical", "a logical", is.logical, .is_any, as.logical)
.check_integers <- .check_vector("numeric", "an integer", is.numeric, .is_whole, as.integer)
.check_doubles <- .check_vector("numeric", "a number", is.numeric, .is_any, as.double)
.check_strings <- .check_vector("character", "a string", is.character, .is_any, as.character)
.check_indices <- .check_vector("numeric", "a (1-based) index", is.numeric, .is_index, as.integer)

# Numbers which may be sent as a buffer, as R holds them: integers stay integers, and are written as `int32`, as TS and
# Python keep an array of `int32`. Any other numbers are held as doubles.
.as_numbers <- function(values) {
    if (!is.integer(values)) {
        storage.mode(values) <- "double"
    }
    values
}

.check_numbers <- .check_vector("numeric", "a number", is.numeric, .is_any, .as_numbers)

# Whole numbers, beyond the range of R's integers too.
.is_whole_number <- function(values) {
    is.finite(values) & values == round(values)
}

.is_wide_index <- function(values) {
    .is_whole_number(values) & values >= 1
}

# Integers and indices held as doubles, as R holds those of the `uint32` dtype.
.check_wide_integers <- .check_vector("numeric", "an integer", is.numeric, .is_whole_number, as.double)
.check_wide_indices <- .check_vector("numeric", "a (1-based) index", is.numeric, .is_wide_index, as.double)

# The dtypes of the buffers of the elements of each scalar type (and of indices).
.numeric_dtypes <- c("float32", "float64", "int8", "int16", "int32", "uint8", "uint16", "uint32")
.integer_dtypes <- c("int8", "int16", "int32", "uint8", "uint16", "uint32")
.element_dtypes <- list(
    number = .numeric_dtypes,
    integer = .integer_dtypes,
    index = .integer_dtypes,
    boolean = "bool",
    string = "string",
    number_or_string = c(.numeric_dtypes, "string")
)

# The maker of checks of vectors which may be sent as a buffer, of the elements of a `kind` (a name of
# `.element_dtypes`). A vector without a "somegraphs_dtype" attribute is checked by `check`. A vector with one keeps
# it, after checking it is a dtype of the elements. Such a vector of doubles is checked by `wide_check`, so it may hold
# integers beyond R's integer range.
.check_typed <- function(check, wide_check, kind) {
    dtypes <- .element_dtypes[[kind]] # ONLY SEEMS TESTED
    dtypes_text <- paste(dtypes, collapse = ", ") # ONLY SEEMS TESTED
    expected <- paste0("a \"somegraphs_dtype\" attribute of one of ", dtypes_text) # ONLY SEEMS TESTED
    function(value, path) { # ONLY SEEMS TESTED
        dtype <- attr(value, "somegraphs_dtype", exact = TRUE) # ONLY SEEMS TESTED
        if (is.null(dtype)) { # ONLY SEEMS TESTED
            return(check(value, path)) # ONLY SEEMS TESTED
        }
        if (!.is_string_scalar(dtype) || !(dtype %in% dtypes)) { # ONLY SEEMS TESTED
            .type_fail(path, expected, dtype) # ONLY SEEMS TESTED
        }
        checked <- if (is.double(value)) wide_check(value, path) else check(value, path) # ONLY SEEMS TESTED
        attr(checked, "somegraphs_dtype") <- dtype # ONLY SEEMS TESTED
        checked # ONLY SEEMS TESTED
    }
}

.check_typed_logicals <- .check_typed(.check_logicals(FALSE), .check_logicals(FALSE), "boolean")
.check_typed_integers <- .check_typed(.check_integers(FALSE), .check_wide_integers(FALSE), "integer")
.check_typed_doubles <- .check_typed(.check_numbers(FALSE), .check_doubles(FALSE), "number")
.check_typed_strings <- .check_typed(.check_strings(FALSE), .check_strings(FALSE), "string")
.check_typed_indices <- .check_typed(.check_indices(FALSE), .check_wide_indices(FALSE), "index")

# The maker of checks of atomic matrices, whose type is `vector_type` and whose elements are each a `what`. The
# matrix's type is `is_type`, each of its elements is `is_valid` (and not missing), and the matrix is held with the
# `storage_mode`, or as numbers (see `.as_numbers`) if it is `NULL`. A factor with a `dim` is accepted as a character
# matrix of its values.
.check_matrix <- function(vector_type, what, is_type, is_valid, storage_mode) {
    function(value, path) { # ONLY SEEMS TESTED
        if (vector_type == "character") { # ONLY SEEMS TESTED
            value <- .as_strings(value) # ONLY SEEMS TESTED
        }
        if (!is.atomic(value) || !is.matrix(value) || !is_type(value)) { # ONLY SEEMS TESTED
            .type_fail(path, paste0("a ", vector_type, " matrix"), value) # ONLY SEEMS TESTED
        }
        invalid <- which(!is_valid(value) | .is_missing(value), arr.ind = TRUE) # ONLY SEEMS TESTED
        if (nrow(invalid) > 0) { # ONLY SEEMS TESTED
            element_path <- .element_path(.element_path(path, invalid[1, 1]), invalid[1, 2]) # ONLY SEEMS TESTED
            .type_fail(element_path, what, value[[invalid[1, 1], invalid[1, 2]]]) # ONLY SEEMS TESTED
        }
        value <- unname(value) # ONLY SEEMS TESTED
        if (is.null(storage_mode)) { # ONLY SEEMS TESTED
            return(.as_numbers(value)) # ONLY SEEMS TESTED
        }
        storage.mode(value) <- storage_mode # ONLY SEEMS TESTED
        value # ONLY SEEMS TESTED
    }
}

.check_matrix_logicals <- .check_matrix("logical", "a logical", is.logical, .is_any, "logical")
.check_matrix_integers <- .check_matrix("numeric", "an integer", is.numeric, .is_whole, "integer")
.check_matrix_doubles <- .check_matrix("numeric", "a number", is.numeric, .is_any, "double")
.check_matrix_strings <- .check_matrix("character", "a string", is.character, .is_any, "character")
.check_matrix_numbers <- .check_matrix("numeric", "a number", is.numeric, .is_any, NULL)
# Integers held as doubles, as R holds those of the `uint32` dtype.
.check_matrix_wide_integers <- .check_matrix("numeric", "an integer", is.numeric, .is_whole_number, "double")

.check_typed_matrix_logicals <- .check_typed(.check_matrix_logicals, .check_matrix_logicals, "boolean")
.check_typed_matrix_integers <- .check_typed(.check_matrix_integers, .check_matrix_wide_integers, "integer")
.check_typed_matrix_doubles <- .check_typed(.check_matrix_numbers, .check_matrix_doubles, "number")
.check_typed_matrix_strings <- .check_typed(.check_matrix_strings, .check_matrix_strings, "string")

# The maker of checks of values of numbers or strings. A `character` value or a factor is checked by `check_strings`,
# and any other value by `check_numbers`.
.check_numbers_or_strings <- function(check_numbers, check_strings) {
    function(value, path) { # ONLY SEEMS TESTED
        if (is.character(value) || is.factor(value)) { # ONLY SEEMS TESTED
            check_strings(value, path) # ONLY SEEMS TESTED
        } else { # ONLY SEEMS TESTED
            check_numbers(value, path) # ONLY SEEMS TESTED
        }
    }
}

.check_typed_numbers_or_strings <- .check_numbers_or_strings(.check_typed_doubles, .check_typed_strings)
.check_typed_matrix_numbers_or_strings <- .check_numbers_or_strings(
    .check_typed_matrix_doubles,
    .check_typed_matrix_strings
)

# The check of a vector of the values of an enum, each of which is one of the `values` (or `NA`, if `is_nullable`).
.check_enums <- function(values, is_nullable) {
    what <- paste0("one of ", paste0("\"", values, "\"", collapse = ", "))
    .check_vector("character", what, is.character, function(elements) elements %in% values, as.character)(is_nullable)
}

# The check of a list, each of whose elements is checked by `check_element`.
.check_list <- function(check_element) {
    function(value, path) { # ONLY SEEMS TESTED
        if (!is.list(value) || is.object(value)) { # ONLY SEEMS TESTED
            .type_fail(path, "a list", value) # ONLY SEEMS TESTED
        }
        check_one <- function(index) check_element(value[[index]], .element_path(path, index)) # ONLY SEEMS TESTED
        lapply(seq_along(value), check_one) # ONLY SEEMS TESTED
    }
}

# Whether a value is an unnamed vector or list (which isn't a struct).
.is_unnamed <- function(value) {
    (is.atomic(value) || (is.list(value) && !is.object(value))) && is.null(dim(value)) && is.null(names(value))
}

# Whether a value is a vector or list (which isn't a struct) with a name for each element.
.is_named <- function(value) {
    (is.atomic(value) || (is.list(value) && !is.object(value))) && is.null(dim(value)) &&
        !is.null(names(value)) && all(names(value) != "")
}

# The check of a struct field, which also accepts an unnamed vector or list of the struct's field values, in order.
.to_struct <- function(struct_name) {
    function(value, path) {
        if (inherits(value, struct_name)) {
            return(value)
        }
        n_fields <- length(.struct_fields[[struct_name]])
        if (.is_unnamed(value) && length(value) == n_fields) {
            return(do.call(get(struct_name, mode = "function"), as.list(value)))
        }
        shorthand <- paste0(" (or an unnamed vector of its ", n_fields, " fields)") # ONLY SEEMS TESTED
        expected <- paste0("a ", struct_name, shorthand) # ONLY SEEMS TESTED
        .type_fail(path, expected, value) # ONLY SEEMS TESTED
    }
}

# Whether a value is a numeric or a character vector (or matrix), as are the arrays of numbers or strings.
.is_numeric_or_character <- function(value) {
    is.numeric(value) || is.character(value)
}

# Whether a value is an atomic array which an array shorthand stands for: a matrix (if `is_matrix`) or else a vector,
# whose type is `is_type`. An all-`NA` logical vector is a vector of any type, as the checks of vectors accept it.
.is_shorthand_array <- function(value, is_matrix, is_type) {
    if (!is.atomic(value) || is.null(value)) {
        return(FALSE)
    }
    if (is_matrix) {
        is.matrix(value) && is_type(value)
    } else {
        is.null(dim(value)) && (is_type(value) || (is.logical(value) && all(.is_missing(value))))
    }
}

# The check of a union field, which also accepts its shorthands. Each of the `scalar_members` is a list of a predicate
# of a scalar (`is_scalar`), the union member it stands for (`member`), and that member's field (`field`). Each of the
# `array_members` is a list of whether its array is a matrix (`is_matrix`), the predicate of the array's type
# (`is_type`), the union member it stands for (`member`), and that member's field (`field`). The `map_member` (if not
# `NULL`) is a list of the union member a named vector or list stands for (`member`), and its fields of the names
# (`keys`) and of the elements (`values`).
.to_union <- function(union_name, scalar_members, array_members, map_member) {
    function(value, path) { # ONLY SEEMS TESTED
        if (inherits(value, union_name)) { # ONLY SEEMS TESTED
            return(value) # ONLY SEEMS TESTED
        }
        value <- .as_strings(value) # ONLY SEEMS TESTED
        # A named vector (even of one element, like `c(A = "red")`) is a map, never a scalar.
        if (!is.null(map_member) && .is_named(value)) { # ONLY SEEMS TESTED
            values <- unname(value) # ONLY SEEMS TESTED
            if (is.list(values) && all(vapply(values, .is_scalar, logical(1)))) { # ONLY SEEMS TESTED
                values <- unlist(values) # ONLY SEEMS TESTED
            }
            field_names <- c(map_member$keys, map_member$values) # ONLY SEEMS TESTED
            arguments <- stats::setNames(list(names(value), values), field_names) # ONLY SEEMS TESTED
            return(do.call(get(map_member$member, mode = "function"), arguments)) # ONLY SEEMS TESTED
        }
        for (shorthand in scalar_members) { # ONLY SEEMS TESTED
            if (shorthand$is_scalar(value)) { # ONLY SEEMS TESTED
                arguments <- stats::setNames(list(value), shorthand$field) # ONLY SEEMS TESTED
                return(do.call(get(shorthand$member, mode = "function"), arguments)) # ONLY SEEMS TESTED
            }
        }
        for (shorthand in array_members) { # ONLY SEEMS TESTED
            if (.is_shorthand_array(value, shorthand$is_matrix, shorthand$is_type)) { # ONLY SEEMS TESTED
                arguments <- stats::setNames(list(value), shorthand$field) # ONLY SEEMS TESTED
                return(do.call(get(shorthand$member, mode = "function"), arguments)) # ONLY SEEMS TESTED
            }
        }
        .type_fail(path, paste0("a ", union_name, " (or one of its shorthands)"), value) # ONLY SEEMS TESTED
    }
}
