#include "simd.h"
#include "somegraphs.h"

SOMEGRAPHS_EXPORT(somegraphs_sum_f32) double somegraphs_sum_f32(const float *values, unsigned n_values) {
    v128_t sums = wasm_f64x2_splat(0.0);
    unsigned index = 0;
    for (; index + 2 <= n_values; index += 2) {
        sums = wasm_f64x2_add(sums, wasm_f64x2_promote_low_f32x4(wasm_v128_load64_zero(values + index)));
    }
    double sum = wasm_f64x2_extract_lane(sums, 0) + wasm_f64x2_extract_lane(sums, 1);
    if (index < n_values) {
        sum += (double)values[index];
    }
    return sum;
}
