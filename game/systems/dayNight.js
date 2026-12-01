// CINDERKEEP systems — the day / dusk / night cycle, hearth fuel burn,
// blizzards, dawn purge, node regrowth, player vitals and the palette
// blending the renderer uses. No DOM or canvas: headless-test safe.
// All regrowth / blizzard randomness draws from the state's seeded stream.

import { S, keys } from '../core/state.js';
import { CX, CY, DAY_DUSK_AT, PALS } from '../core/palette.js';
import { clamp, lerp, dist, mixRgb } from '../core/utils.js';
import { AU } from '../core/audio.js';
import { banner, burst, addTrauma } from './particles.js';
import { placeNode, nearFire } from '../world/map.js';
import { buildSpawnQueue } from '../entities/enemies.js';
import { killEnemy } from './combat.js';
import { victory, gameOver } from './score.js';

export function phaseOf(dayT, day) {
  const nightLen = day >= 5 ? 30 : 25;
  if (dayT < DAY_DUSK_AT) return 'day';
  if (dayT < DAY_DUSK_AT + 15) return 'dusk';
  return 'night';
}

export function dayLength(day) { return DAY_DUSK_AT + 15 + (day >= 5 ? 30 : 25); }

// updateCycle(dt) — advance the clock one tick: phase changes, blizzard
// squalls, dawn (purge + day counter + regrowth), fuel burn, spire charge.
export function updateCycle(dt) {
  const len = dayLength(S.day);
  S.dayT += dt;
  S.elapsed += dt;
  const ph = phaseOf(S.dayT, S.day);
  if (ph !== S.phase) {
    S.prevPhase = S.phase; S.phase = ph;
    if (ph === 'dusk') { banner('DUSK FALLS \u2014 THE DARK WAKES'); AU.sfx('horn'); }
    if (ph === 'night') { buildSpawnQueue(); banner('NIGHT ' + S.day + ' \u2014 HOLD THE FIRELINES'); }
  }
  // blizzard squalls on day 4+
  if (S.day >= 4 && S.phase === 'day') {
    S.blizzardNext -= dt;
    if (S.blizzardNext <= 0) { S.blizzardT = 12; S.blizzardNext = 30 + S.rng() * 20; banner('BLIZZARD SQUALL'); }
  }
  if (S.blizzardT > 0) S.blizzardT -= dt;
  if (S.dayT >= len) {
    // dawn purge + new day
    dawnPurge();
    S.dayT = 0;
    S.day++;
    S.phase = 'day';
    if (S.day >= 6 && !S.endless) { victory('sunrise'); return; }
    banner('DAY ' + S.day + ' \u2014 DAWN RECLAIMS THE KEEP');
    AU.sfx('chime');
    // regrowth (seeded stream — identical every run for a given seed)
    let regrown = 0;
    for (const n of S.nodes) if (!n.alive && n.type === 'bush' && S.rng() < 0.25) { n.alive = true; n.hp = n.maxHp; regrown++; }
    for (let i = 0; i < 4; i++) placeNode(S, S.rng, 'pine', 260, 620, 30);
    for (let i = 0; i < 2; i++) placeNode(S, S.rng, S.rng() < 0.5 ? 'basalt' : 'iron', 620, 1060, 40);
  }
  // hearth fuel burn
  const burn = S.phase === 'day' ? 0.45 : S.phase === 'dusk' ? 0.85 : 1.25;
  let drain = burn * (S.day >= 5 && S.phase === 'night' ? 1.2 : 1);
  const pylons = S.structures.filter(s => s.kind === 'pylon' && s.hp > 0).length;
  drain += pylons * (S.hearth.tier >= 3 ? 0.05 : S.hearth.tier >= 2 ? 0.07 : 0.11);
  if (S.hearth.shelter) drain *= 0.8;
  S.hearth.fuel = clamp(S.hearth.fuel - drain * dt, 0, S.hearth.maxFuel);
  if (S.hearth.fuel <= 0) {
    S.hearth.deadT += dt;
    if (S.hearth.deadT > 10 && S.phase === 'night') { /* Deep Dark: handled in vitals */ }
  } else S.hearth.deadT = 0;
  // dawn spire charging
  if (S.hearth.spireBuilt && S.hearth.spire < 100) {
    if (S.hearth.fuel >= 20) {
      S.hearth.spire += (100 / 35) * dt;
      if (S.hearth.spire >= 100) { S.hearth.spire = 100; victory('spire'); return; }
    }
  }
}

export function dawnPurge() {
  let n = 0;
  for (const e of S.enemies) { if (!e.dead) { killEnemy(e, true); n++; } }
  S.enemies = [];
  if (n > 0) banner('DAWN PURGE \u2014 ' + n + ' SHADES VAPORIZED');
  burst(CX, CY, 40, '#FFD56B', 500);
  addTrauma(0.6);
}

/* ---------------- vitals ---------------- */

export function moving() {
  return keys['w'] || keys['a'] || keys['s'] || keys['d'] || keys['arrowup'] || keys['arrowdown'] || keys['arrowleft'] || keys['arrowright'];
}

export function updateVitals(dt) {
  const p = S.player;
  const inFire = nearFire(p.x, p.y);
  const deepDark = S.hearth.fuel <= 0 && S.hearth.deadT > 10 && S.phase === 'night';
  // warmth
  if (inFire) p.warmth = clamp(p.warmth + 16 * dt, 0, 100);
  else {
    let drain = S.phase === 'day' ? 1.8 : S.phase === 'dusk' ? 5.5 : 14;
    if (S.blizzardT > 0) drain += 4;
    if (deepDark) drain += 20;
    p.warmth = clamp(p.warmth - drain * dt, 0, 100);
  }
  if (p.warmth <= 0) { p.hp -= 6 * dt; if (p.hp <= 0) { p.hp = 0; gameOver('Claimed by Frostbite during Day ' + S.day + ' ' + S.phase); return; } }
  // hunger
  const sprinting = (keys['shift']) && moving();
  p.hunger = clamp(p.hunger - (sprinting ? 1.05 : 0.65) * dt, 0, 100);
  if (p.hunger <= 0) { p.hp -= 4 * dt; if (p.hp <= 0) { p.hp = 0; gameOver('Starved on Day ' + S.day); return; } }
  // regen
  if (p.hunger >= 65 && p.warmth >= 55 && S.time - p.lastHurt > 4) {
    p.hp = clamp(p.hp + 2.5 * dt * (S.hearth.shelter && dist(p.x, p.y, CX, CY) < 180 ? 2 : 1), 0, 100);
  }
  // stamina
  p.staminaDelay = Math.max(0, p.staminaDelay - dt);
  if (p.staminaDelay <= 0) {
    const cap = p.hunger <= 0 ? 35 : 100;
    p.stamina = clamp(p.stamina + (p.hunger < 25 ? 15 : 28) * dt, 0, cap);
  }
  p.chillT = Math.max(0, p.chillT - dt);
  p.stewT = Math.max(0, p.stewT - dt);
  p.iframes = Math.max(0, p.iframes - dt);
}

/* ---------------- palette blending (renderer-facing) ---------------- */

let curPal = null;

export function targetPal() {
  if (S.phase === 'day') return PALS.day;
  if (S.phase === 'dusk') return PALS.dusk;
  return PALS.night;
}

export function blendedPal(dt) {
  const t = targetPal();
  if (!curPal) {
    curPal = { ground: t.ground.slice(), accent: t.accent.slice(), crack: t.crack.slice(), pine: [t.pine[0].slice(), t.pine[1].slice()], trunk: t.trunk.slice(), rock: [t.rock[0].slice(), t.rock[1].slice()], iron: [t.iron[0].slice(), t.iron[1].slice()], berry: t.berry.slice(), dark: t.dark, darkC: t.darkC.slice() };
    return curPal;
  }
  const k = clamp(dt / 4, 0, 1);
  curPal.ground = mixRgb(curPal.ground, t.ground, k);
  curPal.accent = mixRgb(curPal.accent, t.accent, k);
  curPal.crack = mixRgb(curPal.crack, t.crack, k);
  curPal.pine[0] = mixRgb(curPal.pine[0], t.pine[0], k);
  curPal.pine[1] = mixRgb(curPal.pine[1], t.pine[1], k);
  curPal.trunk = mixRgb(curPal.trunk, t.trunk, k);
  curPal.rock[0] = mixRgb(curPal.rock[0], t.rock[0], k);
  curPal.rock[1] = mixRgb(curPal.rock[1], t.rock[1], k);
  curPal.iron[0] = mixRgb(curPal.iron[0], t.iron[0], k);
  curPal.iron[1] = mixRgb(curPal.iron[1], t.iron[1], k);
  curPal.berry = mixRgb(curPal.berry, t.berry, k);
  curPal.dark = lerp(curPal.dark, t.dark, k);
  curPal.darkC = mixRgb(curPal.darkC, t.darkC, k);
  return curPal;
}
