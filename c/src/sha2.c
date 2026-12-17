#include <stddef.h>
#include <stdint.h>

#include "simd.h"
#include "somegraphs.h"

// The bytes of a block of SHA-256, and of SHA-384 and SHA-512.
#define BLOCK_BYTES_32 64U
#define BLOCK_BYTES_64 128U

// The bytes of the length at the end of the padding of SHA-256, and of SHA-384 and SHA-512.
#define LENGTH_BYTES_32 8U
#define LENGTH_BYTES_64 16U

// The rounds of a block of SHA-256, and of SHA-384 and SHA-512.
#define N_ROUNDS_32 64U
#define N_ROUNDS_64 80U

// The round constants of SHA-256 (FIPS 180-4, section 4.2.2).
static const uint32_t ROUND_CONSTANTS_32[N_ROUNDS_32] = {
    0x428a2f98U, 0x71374491U, 0xb5c0fbcfU, 0xe9b5dba5U, 0x3956c25bU, 0x59f111f1U, 0x923f82a4U, 0xab1c5ed5U,
    0xd807aa98U, 0x12835b01U, 0x243185beU, 0x550c7dc3U, 0x72be5d74U, 0x80deb1feU, 0x9bdc06a7U, 0xc19bf174U,
    0xe49b69c1U, 0xefbe4786U, 0x0fc19dc6U, 0x240ca1ccU, 0x2de92c6fU, 0x4a7484aaU, 0x5cb0a9dcU, 0x76f988daU,
    0x983e5152U, 0xa831c66dU, 0xb00327c8U, 0xbf597fc7U, 0xc6e00bf3U, 0xd5a79147U, 0x06ca6351U, 0x14292967U,
    0x27b70a85U, 0x2e1b2138U, 0x4d2c6dfcU, 0x53380d13U, 0x650a7354U, 0x766a0abbU, 0x81c2c92eU, 0x92722c85U,
    0xa2bfe8a1U, 0xa81a664bU, 0xc24b8b70U, 0xc76c51a3U, 0xd192e819U, 0xd6990624U, 0xf40e3585U, 0x106aa070U,
    0x19a4c116U, 0x1e376c08U, 0x2748774cU, 0x34b0bcb5U, 0x391c0cb3U, 0x4ed8aa4aU, 0x5b9cca4fU, 0x682e6ff3U,
    0x748f82eeU, 0x78a5636fU, 0x84c87814U, 0x8cc70208U, 0x90befffaU, 0xa4506cebU, 0xbef9a3f7U, 0xc67178f2U,
};

// The round constants of SHA-384 and SHA-512 (FIPS 180-4, section 4.2.3).
static const uint64_t ROUND_CONSTANTS_64[N_ROUNDS_64] = {
    0x428a2f98d728ae22ULL, 0x7137449123ef65cdULL, 0xb5c0fbcfec4d3b2fULL, 0xe9b5dba58189dbbcULL, 0x3956c25bf348b538ULL,
    0x59f111f1b605d019ULL, 0x923f82a4af194f9bULL, 0xab1c5ed5da6d8118ULL, 0xd807aa98a3030242ULL, 0x12835b0145706fbeULL,
    0x243185be4ee4b28cULL, 0x550c7dc3d5ffb4e2ULL, 0x72be5d74f27b896fULL, 0x80deb1fe3b1696b1ULL, 0x9bdc06a725c71235ULL,
    0xc19bf174cf692694ULL, 0xe49b69c19ef14ad2ULL, 0xefbe4786384f25e3ULL, 0x0fc19dc68b8cd5b5ULL, 0x240ca1cc77ac9c65ULL,
    0x2de92c6f592b0275ULL, 0x4a7484aa6ea6e483ULL, 0x5cb0a9dcbd41fbd4ULL, 0x76f988da831153b5ULL, 0x983e5152ee66dfabULL,
    0xa831c66d2db43210ULL, 0xb00327c898fb213fULL, 0xbf597fc7beef0ee4ULL, 0xc6e00bf33da88fc2ULL, 0xd5a79147930aa725ULL,
    0x06ca6351e003826fULL, 0x142929670a0e6e70ULL, 0x27b70a8546d22ffcULL, 0x2e1b21385c26c926ULL, 0x4d2c6dfc5ac42aedULL,
    0x53380d139d95b3dfULL, 0x650a73548baf63deULL, 0x766a0abb3c77b2a8ULL, 0x81c2c92e47edaee6ULL, 0x92722c851482353bULL,
    0xa2bfe8a14cf10364ULL, 0xa81a664bbc423001ULL, 0xc24b8b70d0f89791ULL, 0xc76c51a30654be30ULL, 0xd192e819d6ef5218ULL,
    0xd69906245565a910ULL, 0xf40e35855771202aULL, 0x106aa07032bbd1b8ULL, 0x19a4c116b8d2d0c8ULL, 0x1e376c085141ab53ULL,
    0x2748774cdf8eeb99ULL, 0x34b0bcb5e19b48a8ULL, 0x391c0cb3c5c95a63ULL, 0x4ed8aa4ae3418acbULL, 0x5b9cca4f7763e373ULL,
    0x682e6ff3d6b2b8a3ULL, 0x748f82ee5defb2fcULL, 0x78a5636f43172f60ULL, 0x84c87814a1f0ab72ULL, 0x8cc702081a6439ecULL,
    0x90befffa23631e28ULL, 0xa4506cebde82bde9ULL, 0xbef9a3f7b2c67915ULL, 0xc67178f2e372532bULL, 0xca273eceea26619cULL,
    0xd186b8c721c0c207ULL, 0xeada7dd6cde0eb1eULL, 0xf57d4f7fee6ed178ULL, 0x06f067aa72176fbaULL, 0x0a637dc5a2c898a6ULL,
    0x113f9804bef90daeULL, 0x1b710b35131c471bULL, 0x28db77f523047d84ULL, 0x32caab7b40c72493ULL, 0x3c9ebe0a15c9bebcULL,
    0x431d67c49c100d4cULL, 0x4cc5d4becb3e42b6ULL, 0x597f299cfc657e2aULL, 0x5fcb6fab3ad6faecULL, 0x6c44198c4a475817ULL,
};

// The initial states of SHA-256, SHA-384 and SHA-512 (FIPS 180-4, section 5.3).
static const uint32_t INITIAL_STATE_256[8] = {
    0x6a09e667U, 0xbb67ae85U, 0x3c6ef372U, 0xa54ff53aU, 0x510e527fU, 0x9b05688cU, 0x1f83d9abU, 0x5be0cd19U,
};
static const uint64_t INITIAL_STATE_384[8] = {
    0xcbbb9d5dc1059ed8ULL, 0x629a292a367cd507ULL, 0x9159015a3070dd17ULL, 0x152fecd8f70e5939ULL,
    0x67332667ffc00b31ULL, 0x8eb44a8768581511ULL, 0xdb0c2e0d64f98fa7ULL, 0x47b5481dbefa4fa4ULL,
};
static const uint64_t INITIAL_STATE_512[8] = {
    0x6a09e667f3bcc908ULL, 0xbb67ae8584caa73bULL, 0x3c6ef372fe94f82bULL, 0xa54ff53a5f1d36f1ULL,
    0x510e527fade682d1ULL, 0x9b05688c2b3e6c1fULL, 0x1f83d9abfb41bd6bULL, 0x5be0cd19137e2179ULL,
};

// A 32-bit value rotated right by some bits (from 1 to 31).
static inline uint32_t rotate_right_32(uint32_t value, unsigned n_bits) {
    return (value >> n_bits) | (value << (32U - n_bits));
}

// A 64-bit value rotated right by some bits (from 1 to 63).
static inline uint64_t rotate_right_64(uint64_t value, unsigned n_bits) {
    return (value >> n_bits) | (value << (64U - n_bits));
}

// The big-endian value of some bytes.
static inline uint64_t read_big_endian(const uint8_t *bytes, unsigned n_bytes) {
    uint64_t value = 0;
    for (unsigned index = 0; index < n_bytes; index += 1) {
        value = (value << 8U) | bytes[index];
    }
    return value;
}

// Write a value as some big-endian bytes, of its low bytes.
static inline void write_big_endian(uint64_t value, uint8_t *bytes, unsigned n_bytes) {
    for (unsigned index = 0; index < n_bytes; index += 1) {
        bytes[n_bytes - 1 - index] = (uint8_t)(value >> (8U * index));
    }
}

// Update the state of SHA-256 by a block. The working variables are named as in FIPS 180-4, section 6.2.2.
static void update_32(uint32_t *state, const uint8_t *block) {
    uint32_t schedule[N_ROUNDS_32];
    for (unsigned round = 0; round < 16; round += 1) {
        schedule[round] = (uint32_t)read_big_endian(block + ((size_t)4 * round), 4);
    }
    for (unsigned round = 16; round < N_ROUNDS_32; round += 1) {
        uint32_t before_15 = schedule[round - 15];
        uint32_t before_2 = schedule[round - 2];
        uint32_t sigma_0 = rotate_right_32(before_15, 7) ^ rotate_right_32(before_15, 18) ^ (before_15 >> 3U);
        uint32_t sigma_1 = rotate_right_32(before_2, 17) ^ rotate_right_32(before_2, 19) ^ (before_2 >> 10U);
        schedule[round] = schedule[round - 16] + sigma_0 + schedule[round - 7] + sigma_1;
    }
    uint32_t a = state[0];
    uint32_t b = state[1];
    uint32_t c = state[2];
    uint32_t d = state[3];
    uint32_t e = state[4];
    uint32_t f = state[5];
    uint32_t g = state[6];
    uint32_t h = state[7];
    for (unsigned round = 0; round < N_ROUNDS_32; round += 1) {
        uint32_t sum_1 = rotate_right_32(e, 6) ^ rotate_right_32(e, 11) ^ rotate_right_32(e, 25);
        uint32_t choice = (e & f) ^ (~e & g);
        uint32_t first = h + sum_1 + choice + ROUND_CONSTANTS_32[round] + schedule[round];
        uint32_t sum_0 = rotate_right_32(a, 2) ^ rotate_right_32(a, 13) ^ rotate_right_32(a, 22);
        uint32_t majority = (a & b) ^ (a & c) ^ (b & c);
        h = g;
        g = f;
        f = e;
        e = d + first;
        d = c;
        c = b;
        b = a;
        a = first + sum_0 + majority;
    }
    state[0] += a;
    state[1] += b;
    state[2] += c;
    state[3] += d;
    state[4] += e;
    state[5] += f;
    state[6] += g;
    state[7] += h;
}

// Update the state of SHA-384 or SHA-512 by a block. The working variables are named as in FIPS 180-4, section 6.4.2.
static void update_64(uint64_t *state, const uint8_t *block) {
    uint64_t schedule[N_ROUNDS_64];
    for (unsigned round = 0; round < 16; round += 1) {
        schedule[round] = read_big_endian(block + ((size_t)8 * round), 8);
    }
    for (unsigned round = 16; round < N_ROUNDS_64; round += 1) {
        uint64_t before_15 = schedule[round - 15];
        uint64_t before_2 = schedule[round - 2];
        uint64_t sigma_0 = rotate_right_64(before_15, 1) ^ rotate_right_64(before_15, 8) ^ (before_15 >> 7U);
        uint64_t sigma_1 = rotate_right_64(before_2, 19) ^ rotate_right_64(before_2, 61) ^ (before_2 >> 6U);
        schedule[round] = schedule[round - 16] + sigma_0 + schedule[round - 7] + sigma_1;
    }
    uint64_t a = state[0];
    uint64_t b = state[1];
    uint64_t c = state[2];
    uint64_t d = state[3];
    uint64_t e = state[4];
    uint64_t f = state[5];
    uint64_t g = state[6];
    uint64_t h = state[7];
    for (unsigned round = 0; round < N_ROUNDS_64; round += 1) {
        uint64_t sum_1 = rotate_right_64(e, 14) ^ rotate_right_64(e, 18) ^ rotate_right_64(e, 41);
        uint64_t choice = (e & f) ^ (~e & g);
        uint64_t first = h + sum_1 + choice + ROUND_CONSTANTS_64[round] + schedule[round];
        uint64_t sum_0 = rotate_right_64(a, 28) ^ rotate_right_64(a, 34) ^ rotate_right_64(a, 39);
        uint64_t majority = (a & b) ^ (a & c) ^ (b & c);
        h = g;
        g = f;
        f = e;
        e = d + first;
        d = c;
        c = b;
        b = a;
        a = first + sum_0 + majority;
    }
    state[0] += a;
    state[1] += b;
    state[2] += c;
    state[3] += d;
    state[4] += e;
    state[5] += f;
    state[6] += g;
    state[7] += h;
}

// The padded last blocks of some bytes: the bytes past their last whole block, the bit 1, zeros, and the number of
// their bits. Give the number of these blocks (1 or 2).
static unsigned padded_tail(const uint8_t *bytes, unsigned n_bytes, unsigned block_bytes, unsigned length_bytes,
                            uint8_t *tail) {
    unsigned n_tail_bytes = n_bytes % block_bytes;
    const uint8_t *tail_bytes = bytes + (n_bytes - n_tail_bytes);
    unsigned n_blocks = n_tail_bytes + 1 + length_bytes <= block_bytes ? 1 : 2;
    for (unsigned index = 0; index < n_blocks * block_bytes; index += 1) {
        tail[index] = index < n_tail_bytes ? tail_bytes[index] : 0;
    }
    tail[n_tail_bytes] = 0x80U;
    write_big_endian((uint64_t)n_bytes * 8U, tail + ((size_t)n_blocks * block_bytes) - 8, 8);
    return n_blocks;
}

// The SHA-256 digest of some bytes.
static void sha256(const uint8_t *bytes, unsigned n_bytes, uint8_t *digest) {
    uint32_t state[8];
    for (unsigned index = 0; index < 8; index += 1) {
        state[index] = INITIAL_STATE_256[index];
    }
    unsigned n_whole_bytes = n_bytes - (n_bytes % BLOCK_BYTES_32);
    for (unsigned offset = 0; offset < n_whole_bytes; offset += BLOCK_BYTES_32) {
        update_32(state, bytes + offset);
    }
    uint8_t tail[2 * BLOCK_BYTES_32];
    unsigned n_tail_blocks = padded_tail(bytes, n_bytes, BLOCK_BYTES_32, LENGTH_BYTES_32, tail);
    for (unsigned block = 0; block < n_tail_blocks; block += 1) {
        update_32(state, tail + ((size_t)block * BLOCK_BYTES_32));
    }
    for (unsigned index = 0; index < 8; index += 1) {
        write_big_endian(state[index], digest + ((size_t)4 * index), 4);
    }
}

// The SHA-384 or SHA-512 digest of some bytes, by the initial state of either, of its first bytes.
static void sha512(const uint8_t *bytes, unsigned n_bytes, const uint64_t *initial_state, unsigned n_digest_bytes,
                   uint8_t *digest) {
    uint64_t state[8];
    for (unsigned index = 0; index < 8; index += 1) {
        state[index] = initial_state[index];
    }
    unsigned n_whole_bytes = n_bytes - (n_bytes % BLOCK_BYTES_64);
    for (unsigned offset = 0; offset < n_whole_bytes; offset += BLOCK_BYTES_64) {
        update_64(state, bytes + offset);
    }
    uint8_t tail[2 * BLOCK_BYTES_64];
    unsigned n_tail_blocks = padded_tail(bytes, n_bytes, BLOCK_BYTES_64, LENGTH_BYTES_64, tail);
    for (unsigned block = 0; block < n_tail_blocks; block += 1) {
        update_64(state, tail + ((size_t)block * BLOCK_BYTES_64));
    }
    for (unsigned index = 0; index < n_digest_bytes / 8; index += 1) {
        write_big_endian(state[index], digest + ((size_t)8 * index), 8);
    }
}

SOMEGRAPHS_EXPORT(somegraphs_sha2)
unsigned somegraphs_sha2(const void *bytes, unsigned n_bytes, unsigned n_digest_bits, uint8_t *digest) {
    switch (n_digest_bits) {
    case 256:
        sha256((const uint8_t *)bytes, n_bytes, digest);
        return 32;
    case 384:
        sha512((const uint8_t *)bytes, n_bytes, INITIAL_STATE_384, 48, digest);
        return 48;
    case 512:
        sha512((const uint8_t *)bytes, n_bytes, INITIAL_STATE_512, 64, digest);
        return 64;
    default:
        return 0;
    }
}
