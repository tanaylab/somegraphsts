#include <stdint.h>

#include "internal.h"

#ifdef __wasm__
// Send a heartbeat, if the page listens for them: the module's import `env.beat` (see `beat` in ts/src/heartbeats.ts).
__attribute__((import_module("env"), import_name("beat"))) void beat(void);
#else
unsigned n_native_beats = 0;

// Natively, a beat only counts itself.
static void beat(void) {
    n_native_beats += 1;
}
#endif

// The units of work counted since the last beat.
static uint64_t n_units_since_beat = 0;

void count_work(uint64_t n_units) {
    n_units_since_beat += n_units;
    if (n_units_since_beat >= UNITS_PER_BEAT) {
        n_units_since_beat %= UNITS_PER_BEAT;
        beat();
    }
}
