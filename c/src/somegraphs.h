/**
 * @file somegraphs.h
 * @brief The numeric functions of SomeGraphs.js, compiled to WebAssembly.
 *
 * All functions are single-threaded and allocate no memory. The caller owns every buffer. Under WebAssembly, pointers
 * are byte offsets into the module's linear memory.
 */
#ifndef SOMEGRAPHS_H
#define SOMEGRAPHS_H

/**
 * @brief Sum Float32 values.
 *
 * The sum is accumulated in two Float64 lanes, which are added at the end, followed by the leftover value (if any). The
 * order of the additions is fixed, so the result is the same on every platform.
 *
 * @param values The values to sum.
 * @param n_values The number of values.
 * @return The sum of the values.
 */
double somegraphs_sum_f32(const float *values, unsigned n_values);

#endif
