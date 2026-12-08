#include <stdint.h>

#include "simd.h"
#include "somegraphs.h"

// The primes of xxHash64.
#define PRIME64_1 0x9E3779B185EBCA87ULL
#define PRIME64_2 0xC2B2AE3D27D4EB4FULL
#define PRIME64_3 0x165667B19E3779F9ULL
#define PRIME64_4 0x85EBCA77C2B2AE63ULL
#define PRIME64_5 0x27D4EB2F165667C5ULL

// The bytes of each stripe of the main loop: 8 for each of its 4 accumulators.
#define STRIPE_BYTES 32U

// A value rotated left by some bits (from 1 to 63).
static inline uint64_t rotate_left(uint64_t value, unsigned n_bits) {
    return (value << n_bits) | (value >> (64U - n_bits));
}

// The 64-bit value at some (possibly unaligned) bytes, in the platform's byte order. xxHash's order is little-endian,
// as is WebAssembly's.
static inline uint64_t read_u64(const uint8_t *bytes) {
    uint64_t value = 0;
    __builtin_memcpy(&value, bytes, sizeof(value));
    return value;
}

// The 32-bit value at some (possibly unaligned) bytes, in the platform's byte order.
static inline uint32_t read_u32(const uint8_t *bytes) {
    uint32_t value = 0;
    __builtin_memcpy(&value, bytes, sizeof(value));
    return value;
}

// An accumulator after one round of taking an input.
static inline uint64_t hash_round(uint64_t accumulator, uint64_t input) {
    accumulator += input * PRIME64_2;
    accumulator = rotate_left(accumulator, 31);
    return accumulator * PRIME64_1;
}

// A hash after merging an accumulator into it.
static inline uint64_t merge_accumulator(uint64_t hash, uint64_t accumulator) {
    hash ^= hash_round(0, accumulator);
    return (hash * PRIME64_1) + PRIME64_4;
}

SOMEGRAPHS_EXPORT(somegraphs_hash64) uint64_t somegraphs_hash64(const void *bytes, unsigned n_bytes) {
    const uint8_t *next = (const uint8_t *)bytes;
    const uint8_t *end = next + n_bytes;
    uint64_t hash = 0;
    if (n_bytes >= STRIPE_BYTES) {
        const uint8_t *last_stripe = end - STRIPE_BYTES;
        uint64_t first = PRIME64_1 + PRIME64_2;
        uint64_t second = PRIME64_2;
        uint64_t third = 0;
        uint64_t fourth = 0 - PRIME64_1;
        do {
            first = hash_round(first, read_u64(next));
            second = hash_round(second, read_u64(next + 8));
            third = hash_round(third, read_u64(next + 16));
            fourth = hash_round(fourth, read_u64(next + 24));
            next += STRIPE_BYTES;
        } while (next <= last_stripe);
        hash = rotate_left(first, 1) + rotate_left(second, 7) + rotate_left(third, 12) + rotate_left(fourth, 18);
        hash = merge_accumulator(hash, first);
        hash = merge_accumulator(hash, second);
        hash = merge_accumulator(hash, third);
        hash = merge_accumulator(hash, fourth);
    } else {
        hash = PRIME64_5;
    }
    hash += n_bytes;
    while (end - next >= 8) {
        hash ^= hash_round(0, read_u64(next));
        hash = (rotate_left(hash, 27) * PRIME64_1) + PRIME64_4;
        next += 8;
    }
    if (end - next >= 4) {
        hash ^= (uint64_t)read_u32(next) * PRIME64_1;
        hash = (rotate_left(hash, 23) * PRIME64_2) + PRIME64_3;
        next += 4;
    }
    while (next < end) {
        hash ^= (uint64_t)*next * PRIME64_5;
        hash = rotate_left(hash, 11) * PRIME64_1;
        next += 1;
    }
    hash ^= hash >> 33U;
    hash *= PRIME64_2;
    hash ^= hash >> 29U;
    hash *= PRIME64_3;
    hash ^= hash >> 32U;
    return hash;
}
