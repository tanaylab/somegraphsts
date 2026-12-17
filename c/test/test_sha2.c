// The native tests of somegraphs_sha2. With --print, also print the digests of the first bytes of the fixed
// determinism inputs (see determinism_inputs.h), for comparing with the WebAssembly build.
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "../src/somegraphs.h"
#include "determinism_inputs.h"

// The most bytes of a digest (of SHA-512).
#define MAX_DIGEST_BYTES 64
// The bytes of a message of a million times "a".
#define MILLION_BYTES 1000000U
// The most bytes which the bytes are shifted by, to test them unaligned.
#define MAX_SHIFT 7

// A published test vector of SHA-2: a message, and its digests by SHA-256, SHA-384 and SHA-512, in hexadecimal.
struct test_vector {
    const char *name;
    const char *message;
    const char *digest_256;
    const char *digest_384;
    const char *digest_512;
};

// The examples of NIST's "Cryptographic Standards and Guidelines" for FIPS 180-4, and the empty message.
#define N_TEST_VECTORS 4
static const struct test_vector TEST_VECTORS[N_TEST_VECTORS] = {
    {
        "the empty message",
        "",
        "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
        "38b060a751ac96384cd9327eb1b1e36a21fdb71114be07434c0cc7bf63f6e1da274edebfe76f65fbd51ad2f14898b95b",
        "cf83e1357eefb8bdf1542850d66d8007d620e4050b5715dc83f4a921d36ce9ce47d0d13c5d85f2b0ff8318d2877eec2f63b931bd47417a"
        "81a538327af927da3e",
    },
    {
        "abc",
        "abc",
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
        "cb00753f45a35e8bb5a03d699ac65007272c32ab0eded1631a8b605a43ff5bed8086072ba1e7cc2358baeca134c825a7",
        "ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce8"
        "0e2a9ac94fa54ca49f",
    },
    {
        "the 448-bit message",
        "abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq",
        "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
        "3391fdddfc8dc7393707a65b1b4709397cf8b1d162af05abfe8f450de5f36bc6b0455a8520bc4e6f5fe95b1fe3c8452b",
        "204a8fc6dda82f0a0ced7beb8e08a41657c16ef468b228a8279be331a703c33596fd15c13b1b07f9aa1d3bea57789ca031ad85c7a71dd7"
        "0354ec631238ca3445",
    },
    {
        "the 896-bit message",
        "abcdefghbcdefghicdefghijdefghijkefghijklfghijklmghijklmnhijklmno"
        "ijklmnopjklmnopqklmnopqrlmnopqrsmnopqrstnopqrstu",
        "cf5b16a778af8380036ce59e7b0492370b249b11e8f07a51afac45037afee9d1",
        "09330c33f71147e83d192fc782cd1b4753111b173b3b05d22fa08086e3b0f712fcc7c71a557e2db966c3e9fa91746039",
        "8e959b75dae313da8cf4f72814fc143f8f7779c6eb9f7fa17299aeadb6889018501d289e4900f7e4331b99dec4b5433ac7d329eeb6dd26"
        "545e96e55b874be909",
    },
};

// The NIST example of a million times "a". The test builds its message.
static const struct test_vector MILLION_VECTOR = {
    "a million a",
    NULL,
    "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0",
    "9d0e1809716474cb086e834e310a4a1ced149e9c00f248527972cec5704c2a5b07b8b3dc38ecc4ebae97ddd87f3d8985",
    "e718483d0ce769644e2e42c7bc15b4638e1f98b13b2044285632a803afa973ebde0ff244877ea60a4cb0432ce577c31beb009c5c2c49aa2e"
    "4eadb217ad8cc09b",
};

// The bits of the digests of each algorithm.
static const unsigned N_DIGEST_BITS[3] = {256, 384, 512};

static int n_failures = 0;

// Write the hexadecimal text of some bytes.
static void write_hex(const uint8_t *bytes, unsigned n_bytes, char *text) {
    static const char DIGITS[] = "0123456789abcdef";
    for (unsigned index = 0; index < n_bytes; index += 1) {
        text[(size_t)2 * index] = DIGITS[bytes[index] >> 4U];
        text[((size_t)2 * index) + 1] = DIGITS[bytes[index] & 0xFU];
    }
    text[(size_t)2 * n_bytes] = '\0';
}

// Expect the digest of some bytes to be a hexadecimal text.
static void expect_digest(const char *name, const void *bytes, unsigned n_bytes, unsigned n_digest_bits,
                          const char *expected) {
    uint8_t digest[MAX_DIGEST_BYTES];
    char actual[(2 * MAX_DIGEST_BYTES) + 1];
    unsigned n_digest_bytes = somegraphs_sha2(bytes, n_bytes, n_digest_bits, digest);
    if (n_digest_bytes != n_digest_bits / 8) {
        fprintf(stderr, "FAIL SHA-%u of %s: expected %u bytes, got %u\n", n_digest_bits, name, n_digest_bits / 8,
                n_digest_bytes);
        n_failures += 1;
        return;
    }
    write_hex(digest, n_digest_bytes, actual);
    if (strcmp(actual, expected) != 0) {
        fprintf(stderr, "FAIL SHA-%u of %s: expected %s, got %s\n", n_digest_bits, name, expected, actual);
        n_failures += 1;
    }
}

// Expect the digests of some bytes to be those of a test vector.
static void expect_digests(const char *name, const void *bytes, unsigned n_bytes, const struct test_vector *vector) {
    expect_digest(name, bytes, n_bytes, 256, vector->digest_256);
    expect_digest(name, bytes, n_bytes, 384, vector->digest_384);
    expect_digest(name, bytes, n_bytes, 512, vector->digest_512);
}

// The digest of other bits than 256, 384 or 512 writes nothing, and gives 0.
static void test_other_bits(void) {
    static const unsigned OTHER_BITS[4] = {0, 128, 224, 1024};
    for (unsigned index = 0; index < 4; index += 1) {
        uint8_t digest[MAX_DIGEST_BYTES] = {0};
        unsigned n_digest_bytes = somegraphs_sha2("abc", 3, OTHER_BITS[index], digest);
        for (unsigned byte = 0; byte < MAX_DIGEST_BYTES; byte += 1) {
            n_digest_bytes += digest[byte];
        }
        if (n_digest_bytes != 0) {
            fprintf(stderr, "FAIL SHA-%u: expected no digest\n", OTHER_BITS[index]);
            n_failures += 1;
        }
    }
}

// The digest of the bytes doesn't depend on their alignment.
static void test_unaligned(void) {
    const struct test_vector *vector = &TEST_VECTORS[N_TEST_VECTORS - 1];
    unsigned n_bytes = (unsigned)strlen(vector->message);
    uint8_t shifted[MAX_SHIFT + 128];
    for (unsigned shift = 1; shift <= MAX_SHIFT; shift += 1) {
        memcpy(shifted + shift, vector->message, n_bytes);
        expect_digests("unaligned bytes", shifted + shift, n_bytes, vector);
    }
}

// The digests of a million times "a".
static int test_million(void) {
    char *million = malloc(MILLION_BYTES);
    if (million == NULL) {
        fprintf(stderr, "FAIL can't allocate a million bytes\n");
        return 0;
    }
    memset(million, 'a', MILLION_BYTES);
    expect_digests(MILLION_VECTOR.name, million, MILLION_BYTES, &MILLION_VECTOR);
    free(million);
    return 1;
}

int main(int argc, char **argv) {
    for (unsigned index = 0; index < N_TEST_VECTORS; index += 1) {
        const struct test_vector *vector = &TEST_VECTORS[index];
        expect_digests(vector->name, vector->message, (unsigned)strlen(vector->message), vector);
    }
    if (!test_million()) {
        return 1;
    }
    test_other_bits();
    test_unaligned();

    if (argc > 1 && strcmp(argv[1], "--print") == 0) {
        float values[DETERMINISM_MAX_VALUES];
        determinism_inputs(values, DETERMINISM_MAX_VALUES);
        for (unsigned n_bytes = 0; n_bytes <= DETERMINISM_MAX_VALUES; n_bytes += DETERMINISM_STEP) {
            for (unsigned algorithm = 0; algorithm < 3; algorithm += 1) {
                uint8_t digest[MAX_DIGEST_BYTES];
                char text[(2 * MAX_DIGEST_BYTES) + 1];
                unsigned n_digest_bytes = somegraphs_sha2(values, n_bytes, N_DIGEST_BITS[algorithm], digest);
                write_hex(digest, n_digest_bytes, text);
                printf("%u %u %s\n", n_bytes, N_DIGEST_BITS[algorithm], text);
            }
        }
    }

    if (n_failures == 0 && argc == 1) {
        printf("all tests passed\n");
    }
    return n_failures == 0 ? 0 : 1;
}
