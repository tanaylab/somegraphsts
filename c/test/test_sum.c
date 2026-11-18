// The native tests of somegraphs_sum_f32. With --print, also print the bit pattern of the sum of each of the fixed
// determinism inputs (see determinism_inputs.h), for comparing with the WebAssembly build.
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#include "../src/somegraphs.h"
#include "determinism_inputs.h"

static int n_failures = 0;

static void expect_equal(const char *name, double actual, double expected) {
    if (actual != expected) {
        fprintf(stderr, "FAIL %s: expected %.17g, got %.17g\n", name, expected, actual);
        n_failures += 1;
    }
}

int main(int argc, char **argv) {
    const float none[1] = {0.0F};
    const float one[1] = {1.5F};
    const float odd[3] = {1.0F, 2.0F, 4.0F};
    const float even[4] = {0.5F, 0.25F, -1.0F, 8.0F};
    expect_equal("no values", somegraphs_sum_f32(none, 0), 0.0);
    expect_equal("one value", somegraphs_sum_f32(one, 1), 1.5);
    expect_equal("odd count", somegraphs_sum_f32(odd, 3), 7.0);
    expect_equal("even count", somegraphs_sum_f32(even, 4), 7.75);

    if (argc > 1 && strcmp(argv[1], "--print") == 0) {
        float values[DETERMINISM_MAX_VALUES];
        for (unsigned n_values = 0; n_values <= DETERMINISM_MAX_VALUES; n_values += DETERMINISM_STEP) {
            determinism_inputs(values, n_values);
            double sum = somegraphs_sum_f32(values, n_values);
            uint64_t bits;
            memcpy(&bits, &sum, sizeof(bits));
            printf("%u %016llx\n", n_values, (unsigned long long)bits);
        }
    }

    if (n_failures == 0 && argc == 1) {
        printf("all tests passed\n");
    }
    return n_failures == 0 ? 0 : 1;
}
