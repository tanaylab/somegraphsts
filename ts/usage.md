---
title: Usage
---

# Usage

The package is `somegraphs`. Its entry is an ES module with its TypeScript declarations. A minified bundle,
`somegraphs.js`, is beside it, for direct use in a page. The declarations use the page's types (e.g. `HTMLElement`),
so a TypeScript project which uses them includes the `DOM` library.

{@includeCode test/consumer/consumer.ts#import}

The examples below are from a test, which the gate type-checks and runs against the packed package.

## Building a graph

Each class's constructor takes one options object, as the other languages take keyword arguments. A struct field takes
an instance, its options object, or a shorthand. A setter takes the same values as the constructor's option. Each value
is checked when it is given. A wrong one throws a `TypeError` or a `RangeError`, naming the field.

{@includeCode test/consumer/consumer.ts#build}

## `to_wire` and `from_wire`

{@link to_wire} writes a value as a message: a JSON text and its binary buffers. {@link from_wire} reads one back, given
its type's name. Julia, Python and R read and write the same messages.

{@includeCode test/consumer/consumer.ts#wire}

## The dtypes

Arrays of numbers are typed arrays. A field keeps a typed array of a dtype it takes, with no copy: `Float32Array`,
`Float64Array`, `Int8Array`, `Int16Array`, `Int32Array`, `Uint8Array`, `Uint16Array` or `Uint32Array` for numbers, and
the integer ones or a `Float64Array` of integers for integers and indices. The message uses the same dtype. A
`BigInt64Array` or a `BigUint64Array` is converted, since the wire has no 64-bit integers: to a `Float64Array` for
numbers, and to an `Int32Array` for integers and indices. Booleans are `boolean[]`, and strings are `string[]`.

{@includeCode test/consumer/consumer.ts#dtypes}

## Drawing a graph

{@link graph_to_figure} validates a graph, then lays it out as a Plotly figure. A graph which can't be drawn throws an
{@link InvalidGraphError}. Its message says what is wrong, and its `path` names the field of the problem.

{@includeCode test/consumer/consumer.ts#figure}
