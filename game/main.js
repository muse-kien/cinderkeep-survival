// CINDERKEEP — browser entry point.
// Wiring only: canvas/input/buttons, the per-frame update step, run flow
// (title -> play -> pause -> end) and the demo hooks the screenshot
// pipeline depends on (?demo=action|day|victory|gameover, ?seed=N,
// ?mute=1, ?shot=*). All rules live in core/, world/, entities/ and
// systems/; all drawing lives in ui/.

import { S, setS, freshState, keys, mouse } from './core/state.js';
import { CX, CY, ARENA_R } from './core/palette.js';
import { clamp, dist } from './core/utils.js';
import { fxRng, DEFAULT_SEED } from './core/rng.js';
import { AU } from './core/audio.js';
import { genWorld, refreshFirelines, nearFire } from './world/map.js';
import { burst, banner } from './systems/particles.js';
import { swing, eatBest, forage, stokeOrRepair, nova, dash } from './systems/combat.js';
import { placeStructure, structureCost, canAfford, nextStructId } from './systems/crafting.js';
import { spawnEnemy, updateEnemies, updateProjectiles } from './entities/enemies.js';
import { updateCycle, updateVitals } from './systems/dayNight.js';
import { loadHigh, rankFor } from './systems/score.js';
import { updateHUD, renderHotbar, renderRecipes, openDrawer, closeDrawer, selectSlot, showEnd, fmtClock, setDrawerTab, getDrawerTab } from './ui/hud.js';
import { initRenderer, render, getCanvas, getCam, setCam } from './ui/renderer.js';

/* ---------------- per-frame update ---------------- */

function update(dt) {
  const p = S.player;
  if (S.hitstop > 0) { S.hitstop -= dt; return; }
  S.time += dt;
  S.trauma = Math.max(0, S.trauma - 2.4 * dt);
  S.bannerT = Math.max(0, S.bannerT - dt);
  S.toastT = Math.max(0, S.toastT - dt);
  p.swingT = Math.max(0, p.swingT - dt);
  p.swingCd = Math.max(0, p.swingCd - dt);
  p.bowCd = Math.max(0, p.bowCd - dt);
  p.dashCd = Math.max(0, p.dashCd - dt);
  p.novaCd = Math.max(0, p.novaCd - dt);
  // movement
  let mx = 0, my = 0;
  if (keys['w'] || keys['arrowup']) my -= 1;
  if (keys['s'] || keys['arrowdown']) my += 1;
  if (keys['a'] || keys['arrowleft']) mx -= 1;
  if (keys['d'] || keys['arrowright']) mx += 1;
  const mlen = Math.hypot(mx, my);
  if (mlen > 0) { mx /= mlen; my /= mlen; }
  const sprint = keys['shift'] && p.stamina > 0 && mlen > 0;
  let speed = 210 * (p.stewT > 0 ? 1.2 : 1) * (p.chillT > 0 ? 0.8 : 1) * (p.warmth <= 0 ? 0.75 : 1) * (sprint ? 1.3 : 1);
  if (sprint) { p.stamina = Math.max(0, p.stamina - 14 * dt); p.staminaDelay = 0.55; }
  if (p.dashT > 0) {
    p.dashT -= dt;
    p.x += p.dashX * 940 * dt;
    p.y += p.dashY * 940 * dt;
  } else {
    p.x += mx * speed * dt;
    p.y += my * speed * dt;
  }
  p.vx = mx * speed; p.vy = my * speed;
  // clamp to arena
  const dc = dist(p.x, p.y, CX, CY);
  if (dc > ARENA_R - 14) { const a = Math.atan2(p.y - CY, p.x - CX); p.x = CX + Math.cos(a) * (ARENA_R - 14); p.y = CY + Math.sin(a) * (ARENA_R - 14); }
  // collide with structures (soft push-out)
  for (const s of S.structures) {
    const d = dist(p.x, p.y, s.x, s.y);
    const min = s.kind === 'pylon' ? 22 : 30;
    if (d < min && d > 0) { const a = Math.atan2(p.y - s.y, p.x - s.x); p.x = s.x + Math.cos(a) * min; p.y = s.y + Math.sin(a) * min; }
  }
  // node lean recovery + hit flash
  for (const n of S.nodes) {
    n.hitT = Math.max(0, n.hitT - dt);
    n.lean = Math.max(0, n.lean - dt * 0.6);
  }
  for (const e of S.enemies) e.hitT = Math.max(0, e.hitT - dt);
  // pickups: magnetic
  for (const pk of S.pickups) {
    pk.t += dt;
    const d = dist(pk.x, pk.y, p.x, p.y);
    if (d < 85) {
      const a = Math.atan2(p.y - pk.y, p.x - pk.x);
      pk.vx += Math.cos(a) * 900 * dt; pk.vy += Math.sin(a) * 900 * dt;
    } else { pk.vx *= Math.pow(0.2, dt); pk.vy *= Math.pow(0.2, dt); }
    pk.x += pk.vx * dt; pk.y += pk.vy * dt;
    if (d < 20) {
      pk.dead = true;
      S.inv[pk.kind] = (S.inv[pk.kind] || 0) + 1;
      AU.sfx('pickup');
    }
  }
  S.pickups = S.pickups.filter(pk => !pk.dead);
  // particles
  for (const pt of S.particles) { pt.life -= dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += 160 * dt; }
  S.particles = S.particles.filter(pt => pt.life > 0);
  for (const f of S.floats) { f.life -= dt; f.y -= 34 * dt; }
  S.floats = S.floats.filter(f => f.life > 0);
  // hearth embers ambient (purely visual: cosmetic fx stream)
  if (fxRng() < dt * 6 && S.hearth.fuel > 0) burst(CX + (fxRng() - 0.5) * 30, CY - 6, 1, '#FF9429', 40);
  // audio ambience
  AU.crackle(dt, nearFire(p.x, p.y));
  if (AU.windFilter) AU.windFilter.frequency.value = S.phase === 'night' ? 700 : S.phase === 'dusk' ? 500 : 320;
  if (AU.windGain) AU.windGain.gain.value = S.phase === 'night' ? 0.1 : 0.05;
  // hold-to-swing / hold-to-shoot
  if (mouse.lmb && S.hotbar <= 2) swing();
  updateCycle(dt);
  if (S.mode !== 'play') return;
  updateVitals(dt);
  if (S.mode !== 'play') return;
  updateEnemies(dt);
  updateProjectiles(dt);
  refreshFirelines();
  updateHUD();
}

/* ---------------- demo hooks ---------------- */

export function buildCampWorld(state) {
  // pre-built diamond camp used for the title backdrop and ?demo=action
  genWorld(state);
  const spots = [[150, 0], [0, 150], [-150, 0], [0, -150]];
  for (const [dx, dy] of spots) {
    state.structures.push({ id: nextStructId(), kind: 'pylon', x: CX + dx, y: CY + dy, hp: 55, maxHp: 55, cd: 0, rot: 0 });
  }
  state.structures.push({ id: nextStructId(), kind: 'wall', x: CX + 320, y: CY + 60, hp: 210, maxHp: 210, cd: 0, rot: 0 });
  state.structures.push({ id: nextStructId(), kind: 'wall', x: CX - 320, y: CY - 60, hp: 210, maxHp: 210, cd: 0, rot: 0 });
  state.structures.push({ id: nextStructId(), kind: 'brazier', x: CX + 90, y: CY + 150, hp: 110, maxHp: 110, cd: 0, rot: 0 });
  state.structures.push({ id: nextStructId(), kind: 'shelter', x: CX - 90, y: CY + 120, hp: 160, maxHp: 160 });
  state.structuresBuilt = 8; state.stats.built = 8; state.stats.pylons = 4;
  state.hearth.tier = 2; state.hearth.maxFuel = 130; state.hearth.fuel = 82; state.hearth.shelter = true; state.tiersUp = 1;
  refreshFirelines();
}

export function applyDemo(demo) {
  if (demo === 'action') {
    setS(freshState(1337)); S.high = loadHigh(); buildCampWorld(S);
    S.day = 3; S.dayT = 76; S.phase = 'night';
    S.player.x = CX + 60; S.player.y = CY + 35;
    S.player.hp = 78; S.player.warmth = 84; S.player.hunger = 76;
    S.player.melee = 'torchspear'; S.player.bow = 'flintbow'; S.player.tool = 'pickaxe';
    S.inv = { wood: 14, stone: 9, iron: 6, berries: 5, shards: 4 };
    S.score = 2340; S.kills = { wisp: 12, stalker: 6, snuffer: 2, howler: 1, warden: 0 };
    S.purgeCount = 8; S.maxLines = 6; S.structuresBuilt = 8; S.tiersUp = 1;
    S.mode = 'play';
    const w1 = spawnEnemy('wisp'); w1.x = CX + 320; w1.y = CY - 120;
    const w2 = spawnEnemy('wisp'); w2.x = CX - 300; w2.y = CY + 200;
    const st = spawnEnemy('stalker'); st.x = CX + 260; st.y = CY + 160; st.state = 'tele'; st.stateT = 0.45; st.teleX = S.player.x; st.teleY = S.player.y;
    const sn = spawnEnemy('snuffer'); sn.x = CX + 100; sn.y = CY - 60; sn.burnT = 1;
    const hw = spawnEnemy('howler'); hw.x = CX - 340; hw.y = CY - 180; hw.state = 'channel'; hw.stateT = 0.75;
    S.orbs.push({ x: hw.x, y: hw.y, vx: 300, vy: 120, life: 1.2 });
    S.spawnQueue = [];
    return true;
  }
  if (demo === 'day') {
    setS(freshState(42)); S.high = loadHigh(); genWorld(S); refreshFirelines();
    S.mode = 'play';
    return true;
  }
  if (demo === 'gameover') {
    setS(freshState(1337)); S.high = loadHigh(); buildCampWorld(S);
    S.day = 4; S.dayT = 80; S.phase = 'night';
    S.hearth.fuel = 22;
    S.player.x = CX + 40; S.player.y = CY + 20; S.player.hp = 0;
    S.mode = 'play';
    S.score = 3845; S.kills = { wisp: 20, stalker: 9, snuffer: 4, howler: 3, warden: 0 };
    S.purgeCount = 8; S.maxLines = 7; S.structuresBuilt = 9; S.tiersUp = 2;
    S.overCause = 'Overwhelmed by a Hollow Stalker while defending the East Fireline';
    S.won = false;
    S.mode = 'over';
    // freeze the scene behind the end screen
    showEnd(false, { day: 4, score: 3845, cause: S.overCause, time: '05:42', trees: 29, pylons: 9, rank: 'A', rows: [['Days Survived', 750], ['Shades Vanquished', 1625], ['Dawn Purges', 600], ['Peak Firelines (7)', 280], ['Structures & Upgrades', 590]] });
    return true;
  }
  if (demo === 'victory') {
    setS(freshState(7)); S.high = loadHigh(); buildCampWorld(S);
    S.day = 6; S.dayT = 2; S.phase = 'day';
    S.mode = 'play';
    S.score = 6420; S.won = true; S.winKind = 'sunrise';
    S.mode = 'win';
    showEnd(true, { score: 6420, rank: 'S', time: '07:30', trees: 34, pylons: 12, rows: [['Days Survived', 1250], ['Shades Vanquished', 2250], ['Dawn Purges', 600], ['Peak Firelines (7)', 280], ['Structures & Upgrades', 540], ['Day 6 Sunrise Victory', 1500]] });
    return true;
  }
  return false;
}

/* ---------------- flow control ---------------- */

function blurActive() { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); }

// Run seeds: a normal run with no explicit seed uses DEFAULT_SEED +
// runIndex, so consecutive runs in one page session get different worlds
// (v1 picked a fresh seed per run; a single fixed seed for every run was
// drift). runIndex counts seedless startRun calls only — demo modes seed
// themselves inside applyDemo() and never consume it. ?seed=N, parsed in
// boot() into urlSeed, acts as the explicit seed for normal runs.
let runIndex = 0;
let urlSeed = null;

function startRun(seed) {
  blurActive();
  let runSeed = seed;
  if (runSeed === undefined) {
    runSeed = urlSeed !== null ? urlSeed : DEFAULT_SEED + runIndex;
    runIndex++;
  }
  setS(freshState(runSeed));
  S.high = loadHigh();
  genWorld(S);
  refreshFirelines();
  document.getElementById('title').classList.add('hidden');
  document.getElementById('endscreen').classList.add('hidden');
  document.getElementById('hud').classList.remove('hidden');
  S.mode = 'play';
  S.player.x = CX; S.player.y = CY + 65;
  banner('DAY 1 \u2014 GATHER BEFORE DUSK');
  renderHotbar(); renderRecipes();
  updateHUD();
}

function toTitle() {
  setS(freshState(1337)); S.high = loadHigh();
  buildCampWorld(S);
  S.mode = 'title';
  document.getElementById('endscreen').classList.add('hidden');
  document.getElementById('hud').classList.add('hidden');
  document.getElementById('title').classList.remove('hidden');
  document.getElementById('pause').classList.add('hidden');
  closeDrawer();
  const best = S.high;
  document.getElementById('best-badge').textContent = best > 0 ? 'BEST: ' + best.toLocaleString('en-US') + ' \u2014 ' + rankFor(best) : 'BEST: \u2014';
}

function togglePause() {
  blurActive();
  if (S.mode === 'play') {
    S.mode = 'pause';
    document.getElementById('pause').classList.remove('hidden');
    document.getElementById('pause-sub').textContent = 'Day ' + S.day + ' \u00B7 ' + fmtClock(S.elapsed) + ' elapsed';
  } else if (S.mode === 'pause') {
    S.mode = 'play';
    document.getElementById('pause').classList.add('hidden');
  }
}

function toggleMute() {
  AU.init();
  AU.setMuted(!AU.muted);
  const label = AU.muted ? 'AUDIO: OFF' : 'AUDIO: ON';
  const b = document.getElementById('btn-audio');
  if (b) b.textContent = label;
  const icon = AU.muted ? '\uD83D\uDD07' : '\uD83D\uDD0A';
  const m1 = document.getElementById('btn-mute');
  const m2 = document.getElementById('btn-mute-title');
  if (m1) m1.innerHTML = icon;
  if (m2) m2.innerHTML = icon;
}

/* ---------------- main loop ---------------- */

let lastT = 0;
function frame(t) {
  const dt = clamp((t - lastT) / 1000, 0, 0.05);
  lastT = t;
  if (S.mode === 'play') update(dt);
  else if (S.mode === 'title') {
    // gentle attract mode: time flows, embers rise, no threats
    S.time += dt;
    S.trauma = Math.max(0, S.trauma - 2.4 * dt);
    if (fxRng() < dt * 6 && S.hearth.fuel > 0) burst(CX + (fxRng() - 0.5) * 30, CY - 6, 1, '#FF9429', 40);
    for (const pt of S.particles) { pt.life -= dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += 160 * dt; }
    S.particles = S.particles.filter(pt => pt.life > 0);
  }
  render(dt);
  if (!window.__shotReady) window.__shotReady = true;
  requestAnimationFrame(frame);
}

/* ---------------- boot & wiring ---------------- */

function boot() {
  const canvas = document.getElementById('game');
  initRenderer(canvas, document.getElementById('minimap'));
  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.floor(window.innerWidth * dpr);
    canvas.height = Math.floor(window.innerHeight * dpr);
    canvas.style.width = window.innerWidth + 'px';
    canvas.style.height = window.innerHeight + 'px';
  };
  window.addEventListener('resize', resize);
  resize();
  // audio preference
  let savedMute = false;
  try { savedMute = localStorage.getItem('cinderkeep_mute') === '1'; } catch (e) {}
  const params = new URLSearchParams(window.location.search);
  AU.muted = savedMute || params.get('mute') === '1';
  // input
  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'tab', ' '].includes(k)) e.preventDefault();
    keys[k] = true;
    AU.init();
    if (k === 'enter') {
      if (S.mode === 'title') startRun();
      else if (S.mode === 'over' || S.mode === 'win') startRun();
      return;
    }
    if (k === 'p' || k === 'escape') {
      if (S.mode === 'play' || S.mode === 'pause') { closeDrawer(); togglePause(); }
      return;
    }
    if (S.mode !== 'play') return;
    if (k >= '1' && k <= '6') selectSlot(parseInt(k, 10) - 1);
    if (k === 'c' || k === 'tab') { const d = document.getElementById('drawer'); d.classList.contains('hidden') ? openDrawer() : closeDrawer(); }
    if (k === ' ') dash();
    if (k === 'e') forage();
    if (k === 'q') eatBest();
    if (k === 'f') nova();
    if (k === 'm') toggleMute();
  });
  window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
  canvas.addEventListener('mousemove', (e) => {
    const cam = getCam();
    mouse.x = e.clientX; mouse.y = e.clientY;
    mouse.wx = e.clientX + cam.x; mouse.wy = e.clientY + cam.y;
  });
  canvas.addEventListener('mousedown', (e) => {
    AU.init();
    if (S.mode !== 'play') return;
    if (e.button === 0) {
      mouse.lmb = true;
      if (S.blueprint) {
        if (placeStructure(S.blueprint, mouse.wx, mouse.wy)) {
          if (!canAfford(structureCost(S.blueprint))) S.blueprint = null;
        }
      } else swing();
    } else if (e.button === 2) stokeOrRepair();
  });
  window.addEventListener('mouseup', (e) => { if (e.button === 0) mouse.lmb = false; });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (S.mode !== 'play') return;
    selectSlot((S.hotbar + (e.deltaY > 0 ? 1 : 5)) % 6);
  }, { passive: false });
  // buttons
  document.getElementById('btn-start').addEventListener('click', () => { AU.init(); startRun(); });
  document.getElementById('btn-pause').addEventListener('click', togglePause);
  document.getElementById('btn-resume').addEventListener('click', togglePause);
  document.getElementById('btn-restart').addEventListener('click', () => { document.getElementById('pause').classList.add('hidden'); startRun(); });
  document.getElementById('btn-audio').addEventListener('click', toggleMute);
  document.getElementById('btn-mute').addEventListener('click', toggleMute);
  document.getElementById('btn-mute-title').addEventListener('click', toggleMute);
  document.getElementById('btn-craft').addEventListener('click', () => { const d = document.getElementById('drawer'); d.classList.contains('hidden') ? openDrawer() : closeDrawer(); });
  document.getElementById('btn-nova').addEventListener('click', nova);
  document.getElementById('btn-close-drawer').addEventListener('click', closeDrawer);
  document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => {
    setDrawerTab(b.dataset.tab);
    document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x === b));
    renderRecipes();
  }));
  document.getElementById('btn-again').addEventListener('click', () => startRun());
  document.getElementById('btn-title').addEventListener('click', toTitle);
  document.getElementById('btn-endless').addEventListener('click', () => {
    S.endless = true;
    S.mode = 'play';
    S.player.hp = Math.max(S.player.hp, 60);
    document.getElementById('endscreen').classList.add('hidden');
    document.getElementById('hud').classList.remove('hidden');
  });
  // demo / seed params
  const demo = params.get('demo');
  const shot = params.get('shot');
  const seedParam = params.get('seed');
  if (seedParam !== null) {
    const parsed = parseInt(seedParam, 10);
    if (Number.isFinite(parsed)) urlSeed = parsed >>> 0;
  }
  if (demo === 'action' || demo === 'day' || demo === 'gameover' || demo === 'victory') {
    applyDemo(demo);
    document.getElementById('title').classList.add('hidden');
    if (S.mode === 'play') document.getElementById('hud').classList.remove('hidden');
    renderHotbar(); renderRecipes(); updateHUD();
  } else if (shot === 'play') {
    applyDemo('day');
    document.getElementById('title').classList.add('hidden');
    document.getElementById('hud').classList.remove('hidden');
    renderHotbar(); renderRecipes(); updateHUD();
  } else if (shot === 'end') {
    applyDemo('gameover');
    document.getElementById('title').classList.add('hidden');
  } else if (shot === 'start') {
    toTitle();
  } else if (seedParam) {
    toTitle();
  } else {
    toTitle();
  }
  setCam(S.player.x - window.innerWidth / 2, S.player.y - window.innerHeight / 2);
  requestAnimationFrame(frame);
}

window.addEventListener('load', boot);
