// CINDERKEEP core — seeded PRNG (mulberry32).
// Every random decision in the game flows through here so a run, a demo
// mode and a screenshot are fully deterministic for a given seed.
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

// Fixed default seed: normal play and every demo mode start from this
// seed unless ?seed=N overrides it, so runs and screenshots reproduce.
export const DEFAULT_SEED = 1337;

let current = mulberry32(DEFAULT_SEED);

// rng() — the single gameplay random source (particles, combat, AI jitter,
// audio noise, spawn placement). Reseeded by freshState() for each run.
export function rng() { return current(); }

// setRngSeed(seed) — restart the gameplay stream from a known seed.
export function setRngSeed(seed) { current = mulberry32(seed >>> 0); }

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
