// CINDERKEEP core — seeded PRNG (mulberry32).
// The seeded streams live here: worldgen and the simulation streams are
// seeded and reproducible for a given seed. Live play advances on
// frame-time dt, so a real-time run is not a fixed-tick replay — only
// the seeded streams themselves reproduce exactly.
// No DOM, no canvas: safe to import from Node tests.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Base seed for normal play: startRun() seeds a run with
// DEFAULT_SEED + runIndex (see main.js), and ?seed=N overrides that with
// an explicit seed. Demo modes pass their own fixed seeds.
export const DEFAULT_SEED = 1337;

let current = mulberry32(DEFAULT_SEED);

// rng() — the shared gameplay random source (combat rolls, AI jitter,
// spawn placement). Reseeded by freshState() for each run. Cosmetic
// draws must NOT come from here: anything consumed per frame, per audio
// buffer or per mute toggle would make gameplay-stream consumption
// depend on frame rate, sample rate or mute state.
export function rng() { return current(); }

// setRngSeed(seed) — restart the gameplay stream from a known seed.
export function setRngSeed(seed) { current = mulberry32(seed >>> 0); }

// fxRng() — the separate cosmetic stream: camera shake, audio noise and
// purely visual particles. It has its own fixed seed and is never
// reseeded by runs, so cosmetic consumption (which varies with frame
// rate, sample rate and mute state) can never perturb the gameplay
// stream, and the visuals still reproduce from the same fixed seed.
const fxCurrent = mulberry32((DEFAULT_SEED ^ 0x9E3779B9) >>> 0);
export function fxRng() { return fxCurrent(); }

// pick(rngFn, arr) — choose one element using an explicit stream.
export function pick(rngFn, arr) { return arr[Math.floor(rngFn() * arr.length)]; }

// shuffle(rngFn, arr) — in-place Fisher-Yates using an explicit stream.
export function shuffle(rngFn, arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rngFn() * (i + 1));
    const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
  }
  return arr;
}
