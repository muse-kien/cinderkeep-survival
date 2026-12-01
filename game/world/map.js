// CINDERKEEP world — seeded world generation (resource nodes, snow drifts,
// obsidian cracks) and the Fireline network: which pylons link, what counts
// as "near fire", hearth light radius and Fireline DPS.
// Pure logic over the state object: no DOM, no canvas. Headless-test safe.

import { S } from '../core/state.js';
import { CX, CY, ARENA_R, TETHER } from '../core/palette.js';
import { dist, distToSegment } from '../core/utils.js';

// placeNode(state, rngFn, type, minR, maxR, hp, extra) — scatter one node
// on a ring around the hearth, rejecting spots too close to the hearth or
// to an existing node. All randomness comes from the caller's stream.
export function placeNode(state, rngFn, type, minR, maxR, hp, extra) {
  for (let tries = 0; tries < 40; tries++) {
    const a = rngFn() * Math.PI * 2;
    const r = minR + rngFn() * (maxR - minR);
    const x = CX + Math.cos(a) * r, y = CY + Math.sin(a) * r;
    if (dist(x, y, CX, CY) < 95) continue;
    let ok = true;
    for (const n of state.nodes) if (dist(x, y, n.x, n.y) < 46) { ok = false; break; }
    if (!ok) continue;
    const node = Object.assign({ type, x, y, hp, maxHp: hp, alive: true, sway: rngFn() * 6.28, lean: 0, leanDir: 0, hitT: 0, thawed: false }, extra || {});
    state.nodes.push(node);
    return node;
  }
  return null;
}

// genWorld(state) — the full seeded layout: a guaranteed starter cluster,
// the pine belt (260-620) and the obsidian rim (620-1060), plus drifts
// and cracks. Same seed -> identical world, every time.
export function genWorld(state) {
  const rngFn = state.rng;
  state.nodes = [];
  // guaranteed starter cluster near the hearth so the first 30s never starve
  const starter = [
    ['pine', 130, -0.4], ['pine', 150, 0.9], ['pine', 180, 2.4], ['pine', 210, -2.2],
    ['basalt', 145, 2.9], ['basalt', 165, -1.4], ['basalt', 200, 0.3],
    ['bush', 130, 1.7], ['bush', 170, -2.8],
  ];
  for (const [type, r, a] of starter) {
    const hp = type === 'pine' ? 30 : type === 'basalt' ? 40 : 1;
    state.nodes.push({ type, x: CX + Math.cos(a) * r, y: CY + Math.sin(a) * r, hp, maxHp: hp, alive: true, sway: rngFn() * 6.28, lean: 0, leanDir: 0, hitT: 0, thawed: false });
  }
  // pine belt 260-620
  for (let i = 0; i < 38; i++) placeNode(state, rngFn, 'pine', 260, 620, 30);
  for (let i = 0; i < 18; i++) placeNode(state, rngFn, 'basalt', 260, 620, 40);
  for (let i = 0; i < 14; i++) placeNode(state, rngFn, 'bush', 260, 620, 1);
  for (let i = 0; i < 6; i++) placeNode(state, rngFn, 'iron', 260, 620, 65);
  // obsidian rim 620-1060
  for (let i = 0; i < 22; i++) placeNode(state, rngFn, 'apine', 620, 1060, 45);
  for (let i = 0; i < 16; i++) placeNode(state, rngFn, 'basalt', 620, 1060, 40);
  for (let i = 0; i < 14; i++) placeNode(state, rngFn, 'iron', 620, 1060, 65);
  for (let i = 0; i < 8; i++) placeNode(state, rngFn, 'cairn', 620, 1060, 50);
  for (let i = 0; i < 6; i++) placeNode(state, rngFn, 'bush', 620, 1060, 1);
  // deterministic snow drifts + obsidian cracks
  state.drifts = [];
  for (let i = 0; i < 90; i++) {
    const a = rngFn() * Math.PI * 2, r = rngFn() * ARENA_R;
    state.drifts.push({ x: CX + Math.cos(a) * r, y: CY + Math.sin(a) * r, rx: 30 + rngFn() * 90, ry: 12 + rngFn() * 30, rot: rngFn() * 3.14 });
  }
  state.cracks = [];
  for (let i = 0; i < 26; i++) {
    const a = rngFn() * Math.PI * 2, r = 200 + rngFn() * 850;
    let x = CX + Math.cos(a) * r, y = CY + Math.sin(a) * r, ang = rngFn() * 6.28;
    const pts = [[x, y]];
    for (let j = 0; j < 4; j++) { ang += (rngFn() - 0.5) * 1.6; x += Math.cos(ang) * (18 + rngFn() * 26); y += Math.sin(ang) * (18 + rngFn() * 26); pts.push([x, y]); }
    state.cracks.push(pts);
  }
}

/* ---------------- firelines ---------------- */

// computeFirelines() — segments {ax,ay,bx,by}: each live pylon links to
// the hearth (when fuel > 10) and to its 3 nearest pylons within TETHER.
export function computeFirelines() {
  const pylons = S.structures.filter(s => s.kind === 'pylon' && s.hp > 0);
  const lines = [];
  const hearthOn = S.hearth.fuel > 10;
  if (hearthOn) {
    for (const p of pylons) if (dist(p.x, p.y, CX, CY) <= TETHER) lines.push({ ax: CX, ay: CY, bx: p.x, by: p.y });
  }
  for (const p of pylons) {
    const near = pylons.filter(q => q !== p && dist(p.x, p.y, q.x, q.y) <= TETHER)
      .sort((a, b) => dist(p.x, p.y, a.x, a.y) - dist(p.x, p.y, b.x, b.y)).slice(0, 3);
    for (const q of near) {
      if (p.id < q.id) lines.push({ ax: p.x, ay: p.y, bx: q.x, by: q.y });
    }
  }
  return lines;
}

export let firelinesCache = [];

export function refreshFirelines() {
  firelinesCache = computeFirelines();
  if (firelinesCache.length > S.maxLines) S.maxLines = firelinesCache.length;
}

export function nearFire(x, y) {
  if (dist(x, y, CX, CY) <= hearthLightRadius()) return true;
  for (const p of S.structures) if (p.kind === 'pylon' && p.hp > 0 && dist(x, y, p.x, p.y) <= 52) return true;
  for (const l of firelinesCache) if (distToSegment(x, y, l.ax, l.ay, l.bx, l.by) <= 52) return true;
  return false;
}

export function hearthLightRadius() {
  const t = S.hearth.tier;
  return 115 + S.hearth.fuel * 1.95 + (t >= 2 ? 60 : 0) + (t >= 3 ? 60 : 0);
}

export function firelineDps() { return S.hearth.tier >= 3 ? 28 : S.hearth.tier >= 2 ? 22 : 16; }

export function isThawed(node) {
  for (const l of firelinesCache) if (distToSegment(node.x, node.y, l.ax, l.ay, l.bx, l.by) <= 75) return true;
  return false;
}
