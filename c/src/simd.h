/**
 * @file simd.h
 * @brief WebAssembly SIMD intrinsics on every platform.
 *
 * Under WebAssembly these are the real `wasm_simd128.h` intrinsics. Natively (for the tests), SIMDe implements the same
 * names, so the same source compiles both ways and gives the same results.
 */
#ifndef SOMEGRAPHS_SIMD_H
#define SOMEGRAPHS_SIMD_H

#ifdef __wasm__
#include <wasm_simd128.h>
/** Export a function from the WebAssembly module under its own name. */
#define SOMEGRAPHS_EXPORT(name) __attribute__((export_name(#name)))
#else
/** Make SIMDe implement the WebAssembly intrinsics under their own names. */
#define SIMDE_ENABLE_NATIVE_ALIASES
#include <simde/wasm/simd128.h>
/** Export a function from the WebAssembly module under its own name (nothing to do natively). */
#define SOMEGRAPHS_EXPORT(name)
#endif

#endif
