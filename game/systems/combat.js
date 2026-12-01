// CINDERKEEP systems — player combat and survival actions: melee swings
// with auto-tool selection, bows, damage / death for enemies and the
// player, eating, foraging, stoking / repairing, Cinder Nova and dash.
// All scatter rolls use the seeded PRNG. No DOM or canvas here.

import { S, keys, mouse } from '../core/state.js';
import { CX, CY } from '../core/palette.js';
import { clamp, dist, angDiff } from '../core/utils.js';
import { rng } from '../core/rng.js';
import { AU } from '../core/audio.js';
import { burst, addFloat, addTrauma, toast } from './particles.js';
import { TOOLS, bestToolFor, bestMelee, nodeYield } from './crafting.js';
import { isThawed, nearFire } from '../world/map.js';
import { gameOver } from './score.js';

export function swing() {
  const p = S.player;
  if (p.swingCd > 0 || p.stamina < 9) return;
  const slot = S.hotbar;
  if (slot === 2) { shootBow(); return; }
  if (slot >= 3) return; // placement slots use clicks, not swings
  const aim = Math.atan2(mouse.wy - p.y, mouse.wx - p.x);
  p.face = aim;
  // find the nearest node / enemy inside the longest tool reach, then pick
  // the best owned tool for that target type (auto-tool per node)
  const maxReach = 96;
  let target = null, targetD = 1e9, isEnemy = false;
  for (const n of S.nodes) {
    if (!n.alive) continue;
    const d = dist(p.x, p.y, n.x, n.y);
    if (d > maxReach + 26) continue;
    const ang = Math.atan2(n.y - p.y, n.x - p.x);
    if (Math.abs(angDiff(ang, aim)) > 1.1) continue;
    if (d < targetD) { targetD = d; target = n; isEnemy = false; }
  }
  for (const e of S.enemies) {
    const d = dist(p.x, p.y, e.x, e.y);
    if (d > maxReach + e.r) continue;
    const ang = Math.atan2(e.y - p.y, e.x - p.x);
    if (Math.abs(angDiff(ang, aim)) > 1.1) continue;
    if (d < targetD) { targetD = d; target = e; isEnemy = true; }
  }
  const toolId = isEnemy ? bestMelee() : (target ? bestToolFor(target.type) : (slot === 0 ? bestToolFor('pine') : bestMelee()));
  const tool = TOOLS[toolId];
  if (target && targetD > tool.reach + (isEnemy ? target.r : 26)) target = null; // whiff: out of this tool's reach
  p.stamina -= 9; p.staminaDelay = 0.55;
  p.swingCd = tool.cd; p.swingT = 0.14;
  AU.sfx('swing');
  addTrauma(0.08);
  if (!target) return;
  if (isEnemy) {
    hurtEnemy(target, tool.dmg, aim, 120, tool.burn);
    AU.sfx('hit');
  } else {
    let mult = tool.vs[target.type] || 0.5;
    if (target.type === 'iron' && isThawed(target)) mult = Math.max(mult, tool.vs.iron === 0.35 ? 0.9 : mult * 1.5);
    target.hp -= tool.dmg * mult;
    target.hitT = 0.075; target.lean = 0.24; target.leanDir = aim;
    if (target.type === 'pine' || target.type === 'apine') { AU.sfx('thwack'); burst(target.x, target.y - 10, 7, '#8a5a2b', 120); }
    else if (target.type === 'iron') { AU.sfx('iron'); burst(target.x, target.y - 8, 9, '#7BE0F5', 200); }
    else { AU.sfx('clink'); burst(target.x, target.y - 8, 8, '#FFE599', 200); }
    S.hitstop = Math.max(S.hitstop, 0.035);
    addTrauma(0.14);
    if (target.hp <= 0) breakNode(target);
  }
}

export function breakNode(n) {
  n.alive = false;
  const y = nodeYield(n.type);
  if (n.type === 'pine' || n.type === 'apine') S.stats.trees++;
  for (const k in y) {
    const count = y[k];
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2;
      S.pickups.push({ kind: k, x: n.x, y: n.y, vx: Math.cos(a) * 90, vy: Math.sin(a) * 90, t: 0 });
    }
  }
  S.stats.gathered += Object.values(y).reduce((a, b) => a + b, 0);
  burst(n.x, n.y - 12, 12, n.type === 'pine' || n.type === 'apine' ? '#3B877A' : '#C4D7E8', 160);
  addFloat(n.x, n.y - 26, '+' + Object.entries(y).map(([k, v]) => v + ' ' + k).join(' '), '#FFE082');
}

export function shootBow() {
  const p = S.player;
  if (!p.bow || p.bowCd > 0 || p.stamina < 12) return;
  p.bowCd = 0.5; p.stamina -= 12; p.staminaDelay = 0.55;
  const aim = Math.atan2(mouse.wy - p.y, mouse.wx - p.x);
  p.face = aim;
  const ember = p.bow === 'emberbow';
  S.projectiles.push({ x: p.x + Math.cos(aim) * 20, y: p.y + Math.sin(aim) * 20, vx: Math.cos(aim) * (ember ? 760 : 640), vy: Math.sin(aim) * (ember ? 760 : 640), dmg: ember ? 40 : 24, range: 420, ember, pierce: ember ? 1 : 0, hit: [] });
  AU.sfx('bow');
  addTrauma(0.12);
}

export function hurtEnemy(e, dmg, ang, kb, burn) {
  e.hp -= dmg;
  e.hitT = 0.075;
  e.kx = Math.cos(ang) * kb; e.ky = Math.sin(ang) * kb;
  if (burn) e.burnT = 2.5;
  addFloat(e.x, e.y - e.r - 6, '-' + Math.round(dmg), '#FF6B4A');
  if (e.hp <= 0) killEnemy(e, false);
}

export function killEnemy(e, purged) {
  e.dead = true;
  const pts = { wisp: 25, stalker: 60, snuffer: 85, howler: 95, warden: 600 }[e.type] || 25;
  if (purged) {
    S.purgeCount++;
    S.score += 75;
    S.inv.shards += 2;
    addFloat(e.x, e.y - 20, 'PURGED +75 \u00B7 +2 shards', '#FFD56B');
  } else {
    S.kills[e.type] = (S.kills[e.type] || 0) + 1;
    S.score += pts;
    const drops = { wisp: 0.5, stalker: 1, snuffer: 1, howler: 2, warden: 8 }[e.type] || 0;
    if (drops) {
      if (e.type === 'wisp' && rng() > 0.5) { /* no shard this time */ }
      else for (let i = 0; i < drops; i++) S.pickups.push({ kind: 'shards', x: e.x, y: e.y, vx: (rng() - 0.5) * 140, vy: (rng() - 0.5) * 140, t: 0 });
    }
  }
  burst(e.x, e.y, 14, '#0a0e1a', 120);
  burst(e.x, e.y, 6, '#5CE1E6', 180);
  if (e.type === 'warden') { S.score += 0; S.bossRef = null; }
  AU.sfx('die');
}

export function hurtPlayer(dmg, cause) {
  const p = S.player;
  if (p.iframes > 0 || S.mode !== 'play') return;
  p.hp -= dmg;
  p.lastHurt = S.time;
  p.iframes = 0.45;
  addTrauma(0.5);
  AU.sfx('hurt');
  addFloat(p.x, p.y - 26, '-' + dmg, '#FF3B5C');
  if (p.hp <= 0) { p.hp = 0; gameOver(cause || 'Slain in the dark'); }
}

export function eatBest() {
  const p = S.player;
  if (S.food.stews > 0) { S.food.stews--; p.hunger = clamp(p.hunger + 55, 0, 100); p.hp = clamp(p.hp + 45, 0, 100); p.warmth = clamp(p.warmth + 45, 0, 100); p.stewT = 20; toast('Ember Stew \u2014 warm, fed, swift'); }
  else if (S.food.skewers > 0) { S.food.skewers--; p.hunger = clamp(p.hunger + 30, 0, 100); p.hp = clamp(p.hp + 18, 0, 100); p.warmth = clamp(p.warmth + 18, 0, 100); toast('Roast Skewer \u2014 +30 hunger'); }
  else if (S.inv.berries > 0) { S.inv.berries--; p.hunger = clamp(p.hunger + 12, 0, 100); p.hp = clamp(p.hp + 3, 0, 100); p.warmth = clamp(p.warmth - 4, 0, 100); toast('Frostberry \u2014 cold, but food'); }
  else { toast('Nothing to eat \u2014 forage berries (E) or roast skewers'); return; }
  AU.sfx('eat');
}

export function forage() {
  const p = S.player;
  // roast at hearth first if berries available and near fire
  if (nearFire(p.x, p.y) && S.inv.berries >= 2 && dist(p.x, p.y, CX, CY) < 130) {
    S.inv.berries -= 2; S.food.skewers++;
    AU.sfx('stoke'); toast('Roasted a skewer (2 berries)');
    return;
  }
  let best = null, bd = 1e9;
  for (const n of S.nodes) {
    if (!n.alive || n.type !== 'bush') continue;
    const d = dist(p.x, p.y, n.x, n.y);
    if (d < 60 && d < bd) { bd = d; best = n; }
  }
  if (best) {
    best.alive = false;
    S.inv.berries += 3; S.stats.gathered += 3;
    addFloat(best.x, best.y - 20, '+3 berries', '#FF4D79');
    AU.sfx('pickup');
  } else toast('No berry bush nearby \u2014 try the hearth to roast');
}

export function stokeOrRepair() {
  const p = S.player;
  if (dist(p.x, p.y, CX, CY) < 95) {
    if (S.inv.wood > 0) {
      S.inv.wood--; S.hearth.fuel = clamp(S.hearth.fuel + 14, 0, S.hearth.maxFuel);
      AU.sfx('stoke'); burst(CX, CY - 10, 10, '#FF9429', 120);
      toast('Stoked the hearth (+14 fuel)');
    } else if (S.inv.shards > 0) {
      S.inv.shards--; S.hearth.fuel = clamp(S.hearth.fuel + 34, 0, S.hearth.maxFuel);
      AU.sfx('stoke'); toast('Fed a shard to the hearth (+34 fuel)');
    } else toast('No wood or shards to stoke with');
    return;
  }
  let best = null, bd = 1e9;
  for (const s of S.structures) {
    if (s.hp >= s.maxHp) continue;
    const d = dist(p.x, p.y, s.x, s.y);
    if (d < 80 && d < bd) { bd = d; best = s; }
  }
  if (best) {
    if (S.inv.wood > 0) { S.inv.wood--; best.hp = clamp(best.hp + 30, 0, best.maxHp); AU.sfx('craft'); toast('Repaired (+30 HP)'); }
    else toast('Need wood to repair');
    return;
  }
  if (S.blueprint) { S.blueprint = null; toast('Blueprint cancelled'); }
}

export function nova() {
  const p = S.player;
  if (p.novaCd > 0) return;
  if (p.stamina < 45 || S.inv.wood < 2) { toast('Nova needs 45 stamina + 2 wood'); return; }
  p.stamina -= 45; S.inv.wood -= 2; p.novaCd = 9; p.staminaDelay = 0.55;
  AU.sfx('nova');
  addTrauma(0.52);
  burst(p.x, p.y, 30, '#FF8C24', 380);
  for (const e of S.enemies) {
    const d = dist(p.x, p.y, e.x, e.y);
    if (d < 140) { hurtEnemy(e, 35, Math.atan2(e.y - p.y, e.x - p.x), 220, false); }
  }
  p.warmth = clamp(p.warmth + 25, 0, 100);
}

export function dash() {
  const p = S.player;
  if (p.dashCd > 0 || p.stamina < 28) return;
  let dx = 0, dy = 0;
  if (keys['w'] || keys['arrowup']) dy -= 1;
  if (keys['s'] || keys['arrowdown']) dy += 1;
  if (keys['a'] || keys['arrowleft']) dx -= 1;
  if (keys['d'] || keys['arrowright']) dx += 1;
  if (!dx && !dy) { dx = Math.cos(p.face); dy = Math.sin(p.face); }
  const len = Math.hypot(dx, dy);
  p.dashX = dx / len; p.dashY = dy / len;
  p.dashT = 0.16; p.dashCd = 0.65; p.iframes = Math.max(p.iframes, 0.18);
  p.stamina -= 28; p.staminaDelay = 0.55;
  AU.sfx('dash');
}
