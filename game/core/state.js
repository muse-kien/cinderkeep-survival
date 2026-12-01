// CINDERKEEP core — the live game state holder and freshState().
// `S` is an ES-module live binding: modules import { S } and always read
// the current run; only setS() may swap the run object itself.
// No DOM or canvas at import time: safe to import from Node tests.

import { CX, CY } from './palette.js';
import { mulberry32, setRngSeed } from './rng.js';

export let S = null;

export function setS(next) { S = next; }

// Shared input singletons (written by main.js event wiring, read by systems).
export const keys = {};
export const mouse = { x: 0, y: 0, wx: 0, wy: 0, lmb: false, rmb: false };

// freshState(seed) — a brand-new run. Creating a state also reseeds the
// shared gameplay PRNG stream, so everything after worldgen (combat
// rolls, AI jitter, spawn placement) reproduces exactly for the same
// seed. Cosmetic draws (particles, shake, audio noise) use the separate
// fxRng stream in rng.js and are never reseeded by a run.
export function freshState(seed) {
  setRngSeed(seed);
  return {
    mode: 'title', day: 1, dayT: 0, elapsed: 0, time: 0,
    seed, rng: mulberry32(seed),
    score: 0, kills: { wisp: 0, stalker: 0, snuffer: 0, howler: 0, warden: 0 },
    purgeCount: 0, maxLines: 0, structuresBuilt: 0, tiersUp: 0, endless: false,
    player: {
      x: CX, y: CY + 65, vx: 0, vy: 0, face: -Math.PI / 2,
      hp: 100, warmth: 100, hunger: 100, stamina: 100,
      lastHurt: -99, swingT: 0, swingCd: 0, bowCd: 0, dashT: 0, dashCd: 0,
      dashX: 0, dashY: 0, novaCd: 0, iframes: 0, staminaDelay: 0, stewT: 0, chillT: 0,
      tool: 'hatchet', melee: 'hatchet', bow: null,
    },
    inv: { wood: 2, stone: 1, iron: 0, berries: 2, shards: 0 },
    food: { skewers: 0, stews: 0 },
    hearth: { fuel: 70, tier: 1, maxFuel: 100, shelter: false, spire: 0, spireBuilt: false, deadT: 0 },
    nodes: [], structures: [], enemies: [], projectiles: [], orbs: [],
    particles: [], floats: [], pickups: [],
    spawnQueue: [], spawnT: 0, nightSpawned: 0,
    trauma: 0, hitstop: 0, blizzardT: 0, blizzardNext: 0,
    blueprint: null, hotbar: 0, phase: 'day', prevPhase: 'day',
    stats: { trees: 0, gathered: 0, built: 0, pylons: 0 },
    overCause: '', overStats: null, won: false, winKind: '',
    bannerT: 0, bannerText: '', toastT: 0, toastText: '',
    high: 0, wardenSpawned: false, bossRef: null,
    drifts: [], cracks: [],
  };
}
