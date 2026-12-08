// The native tests of somegraphs_hash64. With --print, also print the hashes of the first bytes of the fixed
// determinism inputs (see determinism_inputs.h), for comparing with the WebAssembly build.
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#include "../src/somegraphs.h"
#include "determinism_inputs.h"

// The most bytes of the generated buffer which a test hashes.
#define MAX_BYTES 222
// Every length up to this many bytes is tested. These lengths cover the tails (of 8, 4 and single bytes) and the
// 32-byte stripes.
#define MAX_SHORT_BYTES 40
// The most bytes which the bytes are shifted by, to test them unaligned.
#define MAX_SHIFT 7

// A published test vector of XXH64 with the seed 0, over the first bytes of the generated buffer.
struct test_vector {
    unsigned n_bytes;
    uint64_t hash;
};

// The XXH64 cases of xxHash v0.8.2's cli/xsum_sanity_check.c with the seed 0.
#define N_TEST_VECTORS 5
static const struct test_vector TEST_VECTORS[N_TEST_VECTORS] = {
    {0, 0xEF46DB3751D8E999ULL},  {1, 0xE934A84ADB052768ULL},   {4, 0x9136A0DCA57457EEULL},
    {14, 0x8282DCC4994E35C8ULL}, {222, 0xB641AE8CB691C174ULL},
};

// The generated buffer, followed by room to shift it. Its words keep it aligned to 8 bytes.
static uint64_t buffer_words[(MAX_BYTES + MAX_SHIFT + 7) / 8];
// A copy of some of the bytes of the buffer, shifted.
static uint64_t shifted_words[(MAX_BYTES + MAX_SHIFT + 7) / 8];

static int n_failures = 0;

static void expect_hash(const char *name, unsigned n_bytes, uint64_t actual, uint64_t expected) {
    if (actual != expected) {
        fprintf(stderr, "FAIL %s of %u bytes: expected %016llx, got %016llx\n", name, n_bytes,
                (unsigned long long)expected, (unsigned long long)actual);
        n_failures += 1;
    }
}

static void expect_other_hash(const char *name, unsigned n_bytes, uint64_t actual, uint64_t other) {
    if (actual == other) {
        fprintf(stderr, "FAIL %s of %u bytes: expected other than %016llx\n", name, n_bytes, (unsigned long long)other);
        n_failures += 1;
    }
}

// Fill the buffer of xxHash's sanity check: each byte is the top byte of a 64-bit generator.
static void generate_buffer(uint8_t *bytes, unsigned n_bytes) {
    uint64_t generator = 2654435761ULL;
    for (unsigned index = 0; index < n_bytes; index += 1) {
        bytes[index] = (uint8_t)(generator >> 56U);
        generator *= 11400714785074694797ULL;
    }
}

// The hash of each length differs from that of every shorter length, and from the hash with any one byte changed.
static void test_short_lengths(uint8_t *bytes) {
    uint64_t hash_per_length[MAX_SHORT_BYTES + 1];
    for (unsigned n_bytes = 0; n_bytes <= MAX_SHORT_BYTES; n_bytes += 1) {
        uint64_t hash = somegraphs_hash64(bytes, n_bytes);
        hash_per_length[n_bytes] = hash;
        for (unsigned shorter = 0; shorter < n_bytes; shorter += 1) {
            expect_other_hash("a longer prefix", n_bytes, hash, hash_per_length[shorter]);
        }
        for (unsigned index = 0; index < n_bytes; index += 1) {
            bytes[index] ^= 1U;
            expect_other_hash("a changed byte", n_bytes, somegraphs_hash64(bytes, n_bytes), hash);
            bytes[index] ^= 1U;
        }
    }
}

// The hash of the bytes doesn't depend on their alignment.
static void test_unaligned(const uint8_t *bytes) {
    uint8_t *shifted = (uint8_t *)shifted_words;
    for (unsigned shift = 1; shift <= MAX_SHIFT; shift += 1) {
        for (unsigned n_bytes = 0; n_bytes <= MAX_BYTES; n_bytes += 1) {
            memcpy(shifted + shift, bytes, n_bytes);
            expect_hash("unaligned bytes", n_bytes, somegraphs_hash64(shifted + shift, n_bytes),
                        somegraphs_hash64(bytes, n_bytes));
        }
    }
}

int main(int argc, char **argv) {
    uint8_t *bytes = (uint8_t *)buffer_words;
    generate_buffer(bytes, MAX_BYTES);
    for (unsigned index = 0; index < N_TEST_VECTORS; index += 1) {
        const struct test_vector *vector = &TEST_VECTORS[index];
        expect_hash("the test vector", vector->n_bytes, somegraphs_hash64(bytes, vector->n_bytes), vector->hash);
    }
    test_short_lengths(bytes);
    test_unaligned(bytes);

    if (argc > 1 && strcmp(argv[1], "--print") == 0) {
        float values[DETERMINISM_MAX_VALUES];
        determinism_inputs(values, DETERMINISM_MAX_VALUES);
        for (unsigned n_bytes = 0; n_bytes <= DETERMINISM_MAX_VALUES; n_bytes += DETERMINISM_STEP) {
            printf("%u %016llx\n", n_bytes, (unsigned long long)somegraphs_hash64(values, n_bytes));
        }
    }

    if (n_failures == 0 && argc == 1) {
        printf("all tests passed\n");
    }
    return n_failures == 0 ? 0 : 1;
}
