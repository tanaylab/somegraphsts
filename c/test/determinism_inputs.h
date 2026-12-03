// Fixed pseudo-random inputs for checking that the native and the WebAssembly builds give bit-identical results. The
// TypeScript tests generate the very same values (ts/test/determinism.ts), so this generator and these sizes must stay
// in sync with it.
#ifndef DETERMINISM_INPUTS_H
#define DETERMINISM_INPUTS_H

#include <stdint.h>

// The numbers of the values of the sums: from 0 to the maximum, in steps.
#define DETERMINISM_MAX_VALUES 1000
#define DETERMINISM_STEP 37

// The sizes of the matrices of the distances: each number of entries with each number of features.
#define DETERMINISM_N_ENTRIES_SIZES 4
#define DETERMINISM_N_FEATURES_SIZES 7
static const unsigned DETERMINISM_N_ENTRIES[DETERMINISM_N_ENTRIES_SIZES] = {1, 2, 7, 20};
static const unsigned DETERMINISM_N_FEATURES[DETERMINISM_N_FEATURES_SIZES] = {1, 2, 3, 4, 5, 37, 100};

// A 32-bit linear congruential generator (Numerical Recipes constants). Each value uses the top 24 bits, which a
// Float32 holds exactly, scaled to [-1, 1).
static inline void determinism_inputs(float *values, unsigned n_values) {
    uint32_t state = 12345U;
    for (unsigned index = 0; index < n_values; index += 1) {
        state = (state * 1664525U) + 1013904223U;
        values[index] = ((float)(state >> 8U) / 16777216.0F * 2.0F) - 1.0F;
    }
}

#endif
