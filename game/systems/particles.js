// CINDERKEEP systems — particles, floating combat text, screen trauma and
// the toast / banner message channels. Pure state writes only (rendering
// lives in ui/renderer.js), so this module is headless-test safe.

import { S } from '../core/state.js';
import { clamp } from '../core/utils.js';
import { fxRng } from '../core/rng.js';

// Particles are purely visual — nothing in the game logic reads them
// back — so their draws come from the cosmetic fx stream, keeping the
// gameplay stream's consumption independent of effect counts.
export function burst(x, y, n, color, speed) {
  for (let i = 0; i < n; i++) {
    if (S.particles.length >= 320) return;
    const a = fxRng() * Math.PI * 2, sp = speed * (0.3 + fxRng() * 0.7);
    S.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30, life: 0.3 + fxRng() * 0.5, max: 0.8, color, size: 2 + fxRng() * 3 });
  }
}

export function addFloat(x, y, text, color) { S.floats.push({ x, y, text, color, life: 0.9 }); }

export function addTrauma(v) { S.trauma = clamp(S.trauma + v, 0, 1); }

export function toast(text) { S.toastText = text; S.toastT = 2.6; }

export function banner(text) { S.bannerText = text; S.bannerT = 2.8; }
