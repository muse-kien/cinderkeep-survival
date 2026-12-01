// CINDERKEEP headless tests — run with: node --test test.mjs  (or: node test.mjs)
// Imports only the pure modules (rng / state / worldgen / crafting /
// day-cycle). None of them touch DOM or canvas at import time; the UI
// refresh hooks they call no-op without a document.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import { mulberry32, setRngSeed } from './game/core/rng.js';
import { freshState, setS } from './game/core/state.js';
import { genWorld } from './game/world/map.js';
import { updateCycle, dayLength } from './game/systems/dayNight.js';
import { craft } from './game/systems/crafting.js';

// A stable hash of everything about a state that gameplay can observe:
// the rng function itself is dropped (functions do not serialise), and
// bossRef is a live object identity, so it is normalised to a boolean.
function stateHash(state) {
  const plain = JSON.parse(JSON.stringify(state, (k, v) => (k === 'rng' ? undefined : v)));
  plain.bossRef = plain.bossRef ? true : null;
  return createHash('sha256').update(JSON.stringify(plain)).digest('hex');
}

// Simulate N fixed ticks of the day cycle (the transition core) at 60 Hz.
function simulate(seed, ticks) {
  const state = freshState(seed);
  setS(state);
  genWorld(state);
  state.mode = 'play';
  const dt = 1 / 60;
  for (let i = 0; i < ticks; i++) updateCycle(dt);
  return state;
}

test('PRNG: same seed reproduces the same stream', () => {
  const a = mulberry32(99);
  const b = mulberry32(99);
  for (let i = 0; i < 100; i++) assert.equal(a(), b());
});

test('same seed -> identical state hash after N simulated ticks', () => {
  const h1 = stateHash(simulate(2024, 600));
  const h2 = stateHash(simulate(2024, 600));
  assert.equal(h1, h2);
});

test('different seeds -> different states', () => {
  const h1 = stateHash(simulate(2024, 600));
  const h2 = stateHash(simulate(777, 600));
  assert.notEqual(h1, h2);
});

test('day counter advances when the day timer elapses', () => {
  const state = freshState(42);
  setS(state);
  genWorld(state);
  state.mode = 'play';
  assert.equal(state.day, 1);
  // step just past the full length of day 1 in one tick
  updateCycle(dayLength(1) + 0.01);
  assert.equal(state.day, 2);
  assert.equal(state.phase, 'day');
  assert.equal(state.dayT, 0);
});

test('crafting a recipe consumes the required inventory items', () => {
  const state = freshState(42);
  setS(state);
  genWorld(state);
  state.mode = 'play';
  state.inv.wood = 10;
  state.inv.stone = 10;
  const woodBefore = state.inv.wood;
  const stoneBefore = state.inv.stone;
  // Stone Pickaxe costs { wood: 3, stone: 3 }
  const ok = craft('pickaxe');
  assert.equal(ok, true);
  assert.equal(state.inv.wood, woodBefore - 3);
  assert.equal(state.inv.stone, stoneBefore - 3);
  assert.equal(state.player.tool, 'pickaxe');
});

test('crafting fails cleanly when the inventory cannot pay', () => {
  const state = freshState(42);
  setS(state);
  genWorld(state);
  state.mode = 'play';
  state.inv.wood = 0;
  state.inv.stone = 0;
  const ok = craft('pickaxe');
  assert.equal(ok, false);
  assert.equal(state.player.tool, 'hatchet');
});
