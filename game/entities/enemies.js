// CINDERKEEP entities — the five shade types: definitions, night
// composition, seeded spawning, per-type AI state machines, projectiles
// and brazier auto-fire. Spawn scatter and queue shuffling draw from the
// seeded PRNG, so a night replays identically for a given seed.

import { S } from '../core/state.js';
import { CX, CY, ARENA_R } from '../core/palette.js';
import { clamp, dist, distToSegment } from '../core/utils.js';
import { rng, fxRng, shuffle } from '../core/rng.js';
import { AU } from '../core/audio.js';
import { burst, banner, toast, addFloat, addTrauma } from '../systems/particles.js';
import { firelinesCache, firelineDps, refreshFirelines } from '../world/map.js';
import { hurtEnemy, killEnemy, hurtPlayer } from '../systems/combat.js';

export const ENEMY_DEFS = {
  wisp:    { hp: 28,  speed: 135, dmg: 10, r: 12, score: 25, eyes: '#5CE1E6' },
  stalker: { hp: 68,  speed: 155, dmg: 18, r: 15, score: 60, eyes: '#FF4B6E' },
  snuffer: { hp: 95,  speed: 95,  dmg: 16, r: 17, score: 85, eyes: '#FF9F1C' },
  howler:  { hp: 75,  speed: 105, dmg: 14, r: 14, score: 95, eyes: '#4EF2FF' },
  warden:  { hp: 420, speed: 110, dmg: 28, r: 38, score: 600, eyes: '#FF3B66' },
};

export function nightComp(day) {
  switch (day) {
    case 1: return { wisp: 6, stalker: 2, snuffer: 0, howler: 0, interval: 2.8 };
    case 2: return { wisp: 6, stalker: 4, snuffer: 2, howler: 0, interval: 2.1 };
    case 3: return { wisp: 6, stalker: 5, snuffer: 3, howler: 2, interval: 1.6 };
    case 4: return { wisp: 8, stalker: 6, snuffer: 4, howler: 3, interval: 1.25 };
    default: return { wisp: 10, stalker: 6, snuffer: 5, howler: 4, interval: 1.1 };
  }
}

export function spawnEnemy(type) {
  const def = ENEMY_DEFS[type];
  const a = rng() * Math.PI * 2;
  const r = 950 + rng() * 150;
  const x = clamp(CX + Math.cos(a) * r, CX - ARENA_R + 30, CX + ARENA_R - 30);
  const y = clamp(CY + Math.sin(a) * r, CY - ARENA_R + 30, CY + ARENA_R - 30);
  const e = { type, x, y, hp: def.hp * (1 + 0.12 * Math.max(0, S.day - 5)), maxHp: def.hp, speed: def.speed, dmg: def.dmg, r: def.r,
    kx: 0, ky: 0, hitT: 0, burnT: 0, state: 'seek', stateT: 0, atkCd: 0, teleT: 0, teleX: 0, teleY: 0, wob: rng() * 6.28, slamT: 6, summonT: 9, dead: false };
  S.enemies.push(e);
  return e;
}

export function buildSpawnQueue() {
  const c = nightComp(S.day);
  const q = [];
  for (const t of ['wisp', 'stalker', 'snuffer', 'howler']) for (let i = 0; i < c[t]; i++) q.push(t);
  // shuffle with the seeded stream
  shuffle(rng, q);
  S.spawnQueue = q; S.spawnT = 0.5; S.nightSpawned = 0;
  S.wardenSpawned = false;
  if (S.day >= 5) S.spawnQueue.push('warden');
}

export function updateEnemies(dt) {
  const p = S.player;
  // spawning during night
  if (S.phase === 'night' && S.spawnQueue.length) {
    S.spawnT -= dt;
    if (S.spawnT <= 0) {
      const t = S.spawnQueue.shift();
      if (t === 'warden') { const w = spawnEnemy('warden'); S.bossRef = w; S.wardenSpawned = true; banner('THE HOLLOW WARDEN STIRS'); }
      else spawnEnemy(t);
      S.spawnT = nightComp(S.day).interval * (S.hearth.fuel <= 0 ? 0.5 : 1);
    }
  }
  for (const e of S.enemies) {
    if (e.dead) continue;
    e.wob += dt * 6;
    e.hitT = Math.max(0, e.hitT - dt);
    e.atkCd = Math.max(0, e.atkCd - dt);
    e.stateT -= dt;
    // burn from firelines
    if (e.burnT > 0) { e.burnT -= dt; e.hp -= 6 * dt; if (e.hp <= 0) { killEnemy(e, false); continue; } }
    let slowed = false;
    for (const l of firelinesCache) {
      if (distToSegment(e.x, e.y, l.ax, l.ay, l.bx, l.by) < 14) {
        e.hp -= firelineDps() * dt; slowed = true;
        // flame sparks are purely visual: gate them on the cosmetic fx
        // stream so per-frame consumption stays out of the gameplay one
        if (fxRng() < dt * 8) burst(e.x, e.y, 2, '#FF8C24', 90);
        break;
      }
    }
    if (e.hp <= 0) { killEnemy(e, false); continue; }
    const sp = e.speed * (slowed ? 0.7 : 1) * (e.chillT > 0 ? 0.8 : 1);
    const dxp = p.x - e.x, dyp = p.y - e.y, dp = Math.hypot(dxp, dyp) || 1;
    // knockback decay
    e.x += e.kx * dt; e.y += e.ky * dt;
    e.kx *= Math.pow(0.05, dt); e.ky *= Math.pow(0.05, dt);
    const move = (tx, ty, s) => { const d = Math.hypot(tx - e.x, ty - e.y) || 1; e.x += (tx - e.x) / d * s * dt; e.y += (ty - e.y) / d * s * dt; };
    if (e.type === 'wisp') {
      if (e.state === 'seek') { move(p.x, p.y, sp); if (dp < 120 && e.stateT <= 0) { e.state = 'flash'; e.stateT = 0.3; } }
      else if (e.state === 'flash') { if (e.stateT <= 0) { e.state = 'lunge'; e.stateT = 0.35; e.lx = dxp / dp; e.ly = dyp / dp; } }
      else { e.x += e.lx * 320 * dt; e.y += e.ly * 320 * dt; if (e.stateT <= 0) { e.state = 'seek'; e.stateT = 1.2; } }
      if (dp < e.r + 16 && e.atkCd <= 0) { hurtPlayer(e.dmg, 'Torn apart by a Shade Wisp on Night ' + S.day); e.atkCd = 0.9; }
    } else if (e.type === 'stalker') {
      if (e.state === 'seek') { move(p.x, p.y, sp); if (dp < 230) { e.state = 'circle'; e.stateT = 1.2; } }
      else if (e.state === 'circle') { const a = Math.atan2(e.y - p.y, e.x - p.x) + dt * 1.8; e.x = p.x + Math.cos(a) * 210; e.y = p.y + Math.sin(a) * 210; if (e.stateT <= 0) { e.state = 'tele'; e.stateT = 0.45; e.teleX = p.x; e.teleY = p.y; } }
      else if (e.state === 'tele') { if (e.stateT <= 0) { e.state = 'leap'; e.stateT = 0.5; e.lx = (e.teleX - e.x) / (Math.hypot(e.teleX - e.x, e.teleY - e.y) || 1); e.ly = (e.teleY - e.y) / (Math.hypot(e.teleX - e.x, e.teleY - e.y) || 1); } }
      else { e.x += e.lx * 330 * dt; e.y += e.ly * 330 * dt; if (dp < e.r + 16 && e.atkCd <= 0) { hurtPlayer(e.dmg, 'Slain by a Hollow Stalker on Night ' + S.day); e.atkCd = 1; } if (e.stateT <= 0) { e.state = 'seek'; e.stateT = 0.5; } }
    } else if (e.type === 'snuffer') {
      // march to nearest lit pylon, smash it
      let target = null, td = 1e9;
      for (const s of S.structures) if (s.kind === 'pylon' && s.hp > 0) { const d = dist(e.x, e.y, s.x, s.y); if (d < td) { td = d; target = s; } }
      if (!target) target = { x: CX, y: CY, hp: 9999, kind: 'hearth' };
      const dtg = dist(e.x, e.y, target.x, target.y);
      if (dtg < 30) {
        if (e.state !== 'windup') { e.state = 'windup'; e.stateT = 0.5; }
        if (e.stateT <= 0) {
          e.state = 'seek'; e.stateT = 0.8; e.atkCd = 1.1;
          if (target.kind === 'hearth') { S.hearth.fuel = clamp(S.hearth.fuel - 8, 0, S.hearth.maxFuel); addFloat(CX, CY - 40, '-8 FUEL', '#FF6B4A'); }
          else { target.hp -= 32; burst(target.x, target.y, 8, '#FF9F1C', 150); if (target.hp <= 0) { toast('A pylon was smashed!'); refreshFirelines(); } }
          addTrauma(0.2);
        }
      } else { e.state = 'seek'; move(target.x, target.y, sp); }
      if (dp < e.r + 16 && e.atkCd <= 0) { hurtPlayer(e.dmg, 'Crushed by a Pylon Snuffer on Night ' + S.day); e.atkCd = 1; }
    } else if (e.type === 'howler') {
      if (dp > 230) move(p.x, p.y, sp);
      else if (dp < 180) { const a = Math.atan2(e.y - p.y, e.x - p.x); e.x += Math.cos(a) * sp * dt; e.y += Math.sin(a) * sp * dt; }
      if (e.state === 'seek' && dp < 260 && e.stateT <= 0) { e.state = 'channel'; e.stateT = 0.75; }
      else if (e.state === 'channel' && e.stateT <= 0) {
        e.state = 'seek'; e.stateT = 2.2;
        const a = Math.atan2(dyp, dxp);
        S.orbs.push({ x: e.x, y: e.y, vx: Math.cos(a) * 320, vy: Math.sin(a) * 320, life: 2.2 });
        AU.sfx('bow');
      }
      if (dp < e.r + 16 && e.atkCd <= 0) { hurtPlayer(e.dmg, 'Frozen by a Gloom Howler on Night ' + S.day); e.atkCd = 1; }
    } else if (e.type === 'warden') {
      move(p.x, p.y, sp);
      e.slamT -= dt; e.summonT -= dt;
      if (e.slamT <= 0) { e.state = 'slam'; e.stateT = 0.8; e.slamT = 6; e.teleX = p.x; e.teleY = p.y; }
      if (e.state === 'slam' && e.stateT <= 0) {
        e.state = 'seek';
        if (dist(p.x, p.y, e.teleX, e.teleY) < 180) hurtPlayer(e.dmg, 'Shattered by the Hollow Warden on Night 5');
        burst(e.teleX, e.teleY, 20, '#FF3B66', 200); addTrauma(0.6);
      }
      if (e.summonT <= 0) { e.summonT = 9; spawnEnemy('wisp'); spawnEnemy('wisp'); }
      if (dp < e.r + 18 && e.atkCd <= 0) { hurtPlayer(e.dmg, 'Shattered by the Hollow Warden on Night 5'); e.atkCd = 1; }
    }
    // keep inside arena
    const dc = dist(e.x, e.y, CX, CY);
    if (dc > ARENA_R - 10) { const a = Math.atan2(e.y - CY, e.x - CX); e.x = CX + Math.cos(a) * (ARENA_R - 10); e.y = CY + Math.sin(a) * (ARENA_R - 10); }
  }
  S.enemies = S.enemies.filter(e => !e.dead);
}

export function updateProjectiles(dt) {
  for (const pr of S.projectiles) {
    pr.x += pr.vx * dt; pr.y += pr.vy * dt; pr.range -= Math.hypot(pr.vx, pr.vy) * dt;
    for (const e of S.enemies) {
      if (e.dead || pr.hit.includes(e)) continue;
      if (dist(pr.x, pr.y, e.x, e.y) < e.r + 6) {
        hurtEnemy(e, pr.dmg, Math.atan2(pr.vy, pr.vx), 90, pr.ember);
        if (pr.ember) e.burnT = 2;
        pr.hit.push(e);
        if (pr.pierce > 0) { pr.pierce--; } else { pr.range = 0; }
        break;
      }
    }
  }
  S.projectiles = S.projectiles.filter(pr => pr.range > 0 && dist(pr.x, pr.y, CX, CY) < ARENA_R + 100);
  for (const o of S.orbs) {
    o.x += o.vx * dt; o.y += o.vy * dt; o.life -= dt;
    const p = S.player;
    if (dist(o.x, o.y, p.x, p.y) < 18) { o.life = 0; p.chillT = 2; p.warmth = clamp(p.warmth - 15, 0, 100); hurtPlayer(14, 'Frozen by a Gloom Howler on Night ' + S.day); }
  }
  S.orbs = S.orbs.filter(o => o.life > 0);
  // braziers auto-fire
  for (const s of S.structures) {
    if (s.kind !== 'brazier' || s.hp <= 0) continue;
    s.cd -= dt;
    // needs a fire connection: near hearth or a pylon
    let connected = dist(s.x, s.y, CX, CY) <= 230;
    if (!connected) for (const q of S.structures) if (q.kind === 'pylon' && dist(s.x, s.y, q.x, q.y) <= 230) { connected = true; break; }
    if (!connected || s.cd > 0) continue;
    let best = null, bd = 230;
    for (const e of S.enemies) { const d = dist(s.x, s.y, e.x, e.y); if (d < bd) { bd = d; best = e; } }
    if (best) {
      s.cd = 1.15;
      const a = Math.atan2(best.y - s.y, best.x - s.x);
      S.projectiles.push({ x: s.x, y: s.y - 14, vx: Math.cos(a) * 520, vy: Math.sin(a) * 520, dmg: 18, range: 260, ember: true, pierce: 0, hit: [], homing: best });
    }
  }
  for (const pr of S.projectiles) {
    if (pr.homing && !pr.homing.dead) {
      const a = Math.atan2(pr.homing.y - pr.y, pr.homing.x - pr.x);
      const sp = Math.hypot(pr.vx, pr.vy);
      pr.vx = Math.cos(a) * sp; pr.vy = Math.sin(a) * sp;
    }
  }
}
