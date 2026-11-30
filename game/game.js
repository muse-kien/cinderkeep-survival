/* ============================================================================
   CINDERKEEP — "String the fire. Hold the night."
   A top-down 2.5D survival game: the last Pyrekeeper rebuilds a burnt-out
   mountain hold through day/night cycles, stringing Ember Pylons into
   blazing Firelines and holding the walls against what comes after dark.
   100% offline: procedural canvas art, procedural WebAudio, system fonts.
   ============================================================================ */

'use strict';

/* ---------------- constants ---------------- */
const WORLD = 2400, CX = 1200, CY = 1200, ARENA_R = 1120;
const DAY_LEN = 90, DAY_DUSK_AT = 50, DAY_NIGHT_AT = 65; // day 50s / dusk 15s / night 25s
const HEARTH = { x: CX, y: CY };
const TETHER = 220;          // fireline link range
const PYLON_LIGHT = 105;
const WALLET_NOTE = 'CINDERKEEP v1 — built for make.fun best-survival-game-20261130-2200';

/* ---------------- utils ---------------- */
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function lerp(a, b, t) { return a + (b - a) * t; }
function dist(ax, ay, bx, by) { const dx = bx - ax, dy = by - ay; return Math.sqrt(dx * dx + dy * dy); }
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function pick(rng, arr) { return arr[Math.floor(rng() * arr.length)]; }
function hexRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16 & 255, n >> 8 & 255, n & 255];
}
function mixRgb(a, b, t) {
  return [lerp(a[0], b[0], t) | 0, lerp(a[1], b[1], t) | 0, lerp(a[2], b[2], t) | 0];
}
function rgbStr(c, alpha) {
  return alpha === undefined ? `rgb(${c[0]},${c[1]},${c[2]})` : `rgba(${c[0]},${c[1]},${c[2]},${alpha})`;
}

/* ---------------- palettes (day / dusk / night) ---------------- */
const PALS = {
  day:  { ground: hexRgb('#243447'), accent: hexRgb('#334A62'), crack: hexRgb('#101722'), pine: [hexRgb('#1F5C58'), hexRgb('#3B877A')], trunk: hexRgb('#6B442A'), rock: [hexRgb('#4E5D70'), hexRgb('#7C8FA6')], iron: [hexRgb('#7BE0F5'), hexRgb('#C4D7E8')], berry: hexRgb('#FF4D79'), dark: 0.14, darkC: [10, 18, 32] },
  dusk: { ground: hexRgb('#232038'), accent: hexRgb('#392C4A'), crack: hexRgb('#0E0B1A'), pine: [hexRgb('#243A4D'), hexRgb('#4E4D6B')], trunk: hexRgb('#543124'), rock: [hexRgb('#4A435C'), hexRgb('#7D6982')], iron: [hexRgb('#69A9D1'), hexRgb('#B5A8C7')], berry: hexRgb('#F03E6B'), dark: 0.56, darkC: [42, 16, 46] },
  night:{ ground: hexRgb('#0F1424'), accent: hexRgb('#171F36'), crack: hexRgb('#06080F'), pine: [hexRgb('#122334'), hexRgb('#1D374D')], trunk: hexRgb('#3B211B'), rock: [hexRgb('#272E42'), hexRgb('#454F6B')], iron: [hexRgb('#3E75A8'), hexRgb('#7987A8')], berry: hexRgb('#CC2E5A'), dark: 0.89, darkC: [6, 9, 20] },
};
const FIRE = { core: '#FFF4C2', glow: '#FF9429', ember: '#E84A1D', lineCore: '#FFE89E' };

/* ---------------- audio (100% procedural WebAudio) ---------------- */
const AU = {
  ctx: null, master: null, muted: false, windGain: null, windFilter: null, crackleT: 0,
  init() {
    if (this.ctx) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.55;
      this.master.connect(this.ctx.destination);
      // wind bed: looped noise through a slowly swept bandpass
      const len = this.ctx.sampleRate * 2;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      const src = this.ctx.createBufferSource();
      src.buffer = buf; src.loop = true;
      this.windFilter = this.ctx.createBiquadFilter();
      this.windFilter.type = 'bandpass'; this.windFilter.frequency.value = 320; this.windFilter.Q.value = 0.8;
      this.windGain = this.ctx.createGain(); this.windGain.gain.value = 0.05;
      src.connect(this.windFilter); this.windFilter.connect(this.windGain); this.windGain.connect(this.master);
      src.start();
    } catch (e) { /* audio is garnish: never break the game */ }
  },
  setMuted(m) {
    this.muted = m;
    try { localStorage.setItem('cinderkeep_mute', m ? '1' : '0'); } catch (e) {}
    if (this.master && this.ctx) this.master.gain.linearRampToValueAtTime(m ? 0 : 0.55, this.ctx.currentTime + 0.04);
  },
  tone(freqA, freqB, dur, type, vol, when) {
    if (!this.ctx || this.muted) return;
    try {
      const t0 = this.ctx.currentTime + (when || 0);
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(freqA, t0);
      if (freqB) o.frequency.exponentialRampToValueAtTime(Math.max(1, freqB), t0 + dur);
      g.gain.setValueAtTime(vol || 0.2, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      o.connect(g); g.connect(this.master);
      o.start(t0); o.stop(t0 + dur + 0.02);
    } catch (e) {}
  },
  noise(dur, filterFreq, q, vol, type) {
    if (!this.ctx || this.muted) return;
    try {
      const t0 = this.ctx.currentTime;
      const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      const src = this.ctx.createBufferSource(); src.buffer = buf;
      const f = this.ctx.createBiquadFilter(); f.type = type || 'bandpass'; f.frequency.value = filterFreq; f.Q.value = q || 1;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(vol || 0.2, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      src.connect(f); f.connect(g); g.connect(this.master);
      src.start(t0);
    } catch (e) {}
  },
  sfx(name) {
    if (!this.ctx || this.muted) return;
    switch (name) {
      case 'thwack': this.noise(0.065, 620, 2.2, 0.5); this.tone(170, 68, 0.085, 'triangle', 0.35); break;
      case 'clink': this.tone(1480, 1480, 0.14, 'sine', 0.22); this.tone(2310, 2310, 0.1, 'square', 0.08); this.noise(0.025, 4000, 1, 0.15, 'highpass'); break;
      case 'iron': this.tone(1480, 1480, 0.14, 'sine', 0.22); this.tone(3420, 3420, 0.12, 'sine', 0.12); break;
      case 'pickup': this.tone(520 + Math.min(460, (this._combo = (this._combo || 0) + 60)), 0, 0.09, 'sine', 0.18); break;
      case 'snap': this.tone(110, 38, 0.22, 'sine', 0.5); this.noise(0.32, 1200, 1, 0.25); this.tone(440, 440, 0.2, 'triangle', 0.12); this.tone(660, 660, 0.2, 'triangle', 0.1); break;
      case 'stoke': this.noise(0.26, 500, 1, 0.3, 'lowpass'); break;
      case 'swing': this.noise(0.09, 800, 1, 0.2, 'highpass'); break;
      case 'hit': this.tone(210, 55, 0.11, 'sawtooth', 0.3); break;
      case 'bow': this.tone(340, 190, 0.1, 'triangle', 0.25); break;
      case 'dash': this.noise(0.13, 1400, 1, 0.18); break;
      case 'nova': this.tone(90, 28, 0.42, 'sine', 0.55); this.noise(0.38, 900, 0.7, 0.3); break;
      case 'hurt': this.tone(130, 130, 0.18, 'sawtooth', 0.3); this.tone(138, 138, 0.18, 'sawtooth', 0.25); break;
      case 'horn': this.tone(110, 110, 1.4, 'sawtooth', 0.16); this.tone(165, 165, 1.4, 'sawtooth', 0.12); break;
      case 'chime': [523, 659, 784, 1175].forEach((f, i) => this.tone(f, f, 1.2, 'triangle', 0.14, i * 0.12)); break;
      case 'eat': this.tone(660, 660, 0.08, 'sine', 0.18); this.tone(880, 880, 0.1, 'sine', 0.15, 0.09); break;
      case 'craft': this.tone(392, 392, 0.12, 'triangle', 0.2); this.tone(587, 587, 0.16, 'triangle', 0.18, 0.1); break;
      case 'die': this.tone(220, 40, 0.6, 'sawtooth', 0.3); break;
    }
  },
  crackle(dt, nearFire) {
    if (!this.ctx || this.muted) return;
    this.crackleT -= dt;
    if (this.crackleT <= 0) {
      this.crackleT = 0.12 + Math.random() * 0.3;
      if (nearFire && Math.random() < 0.7) this.noise(0.006, 5200, 2, 0.05 + Math.random() * 0.06, 'highpass');
    }
  },
};

/* ---------------- input ---------------- */
const keys = {};
const mouse = { x: 0, y: 0, wx: 0, wy: 0, lmb: false, rmb: false };
let canvas, ctx2d, lightCanvas, lightCtx, minimap, mmCtx;

/* ---------------- game state ---------------- */
let S = null;
function freshState(seed) {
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

/* ---------------- world generation ---------------- */
function placeNode(S, rng, type, minR, maxR, hp, extra) {
  for (let tries = 0; tries < 40; tries++) {
    const a = rng() * Math.PI * 2;
    const r = minR + rng() * (maxR - minR);
    const x = CX + Math.cos(a) * r, y = CY + Math.sin(a) * r;
    if (dist(x, y, CX, CY) < 95) continue;
    let ok = true;
    for (const n of S.nodes) if (dist(x, y, n.x, n.y) < 46) { ok = false; break; }
    if (!ok) continue;
    const node = Object.assign({ type, x, y, hp, maxHp: hp, alive: true, sway: rng() * 6.28, lean: 0, leanDir: 0, hitT: 0, thawed: false }, extra || {});
    S.nodes.push(node);
    return node;
  }
  return null;
}
function genWorld(S) {
  const rng = S.rng;
  S.nodes = [];
  // guaranteed starter cluster near the hearth so the first 30s never starve
  const starter = [
    ['pine', 130, -0.4], ['pine', 150, 0.9], ['pine', 180, 2.4], ['pine', 210, -2.2],
    ['basalt', 145, 2.9], ['basalt', 165, -1.4], ['basalt', 200, 0.3],
    ['bush', 130, 1.7], ['bush', 170, -2.8],
  ];
  for (const [type, r, a] of starter) {
    const hp = type === 'pine' ? 30 : type === 'basalt' ? 40 : 1;
    S.nodes.push({ type, x: CX + Math.cos(a) * r, y: CY + Math.sin(a) * r, hp, maxHp: hp, alive: true, sway: rng() * 6.28, lean: 0, leanDir: 0, hitT: 0, thawed: false });
  }
  // pine belt 260-620
  for (let i = 0; i < 38; i++) placeNode(S, rng, 'pine', 260, 620, 30);
  for (let i = 0; i < 18; i++) placeNode(S, rng, 'basalt', 260, 620, 40);
  for (let i = 0; i < 14; i++) placeNode(S, rng, 'bush', 260, 620, 1);
  for (let i = 0; i < 6; i++) placeNode(S, rng, 'iron', 260, 620, 65);
  // obsidian rim 620-1060
  for (let i = 0; i < 22; i++) placeNode(S, rng, 'apine', 620, 1060, 45);
  for (let i = 0; i < 16; i++) placeNode(S, rng, 'basalt', 620, 1060, 40);
  for (let i = 0; i < 14; i++) placeNode(S, rng, 'iron', 620, 1060, 65);
  for (let i = 0; i < 8; i++) placeNode(S, rng, 'cairn', 620, 1060, 50);
  for (let i = 0; i < 6; i++) placeNode(S, rng, 'bush', 620, 1060, 1);
  // deterministic snow drifts + obsidian cracks
  S.drifts = [];
  for (let i = 0; i < 90; i++) {
    const a = rng() * Math.PI * 2, r = rng() * ARENA_R;
    S.drifts.push({ x: CX + Math.cos(a) * r, y: CY + Math.sin(a) * r, rx: 30 + rng() * 90, ry: 12 + rng() * 30, rot: rng() * 3.14 });
  }
  S.cracks = [];
  for (let i = 0; i < 26; i++) {
    const a = rng() * Math.PI * 2, r = 200 + rng() * 850;
    let x = CX + Math.cos(a) * r, y = CY + Math.sin(a) * r, ang = rng() * 6.28;
    const pts = [[x, y]];
    for (let j = 0; j < 4; j++) { ang += (rng() - 0.5) * 1.6; x += Math.cos(ang) * (18 + rng() * 26); y += Math.sin(ang) * (18 + rng() * 26); pts.push([x, y]); }
    S.cracks.push(pts);
  }
}

/* ---------------- firelines ---------------- */
function computeFirelines() {
  // returns array of {ax,ay,bx,by} segments; pylon links to hearth + up to 3 nearest pylons within 220px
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
let firelinesCache = [];
function refreshFirelines() {
  firelinesCache = computeFirelines();
  if (firelinesCache.length > S.maxLines) S.maxLines = firelinesCache.length;
}
function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
  let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = clamp(t, 0, 1);
  return dist(px, py, ax + dx * t, ay + dy * t);
}
function nearFire(x, y) {
  if (dist(x, y, CX, CY) <= hearthLightRadius()) return true;
  for (const p of S.structures) if (p.kind === 'pylon' && p.hp > 0 && dist(x, y, p.x, p.y) <= 52) return true;
  for (const l of firelinesCache) if (distToSegment(x, y, l.ax, l.ay, l.bx, l.by) <= 52) return true;
  return false;
}
function hearthLightRadius() {
  const t = S.hearth.tier;
  return 115 + S.hearth.fuel * 1.95 + (t >= 2 ? 60 : 0) + (t >= 3 ? 60 : 0);
}
function firelineDps() { return S.hearth.tier >= 3 ? 28 : S.hearth.tier >= 2 ? 22 : 16; }

/* ---------------- recipes ---------------- */
const RECIPES = [
  // GEAR
  { id: 'pickaxe', tab: 'gear', name: 'Stone Pickaxe', icon: '\u26CF\uFE0F', tag: '14 DMG \u00B7 1.3x STONE', cost: { wood: 3, stone: 3 }, desc: 'Upgrades your tool slot. Best tool auto-applies per node.' },
  { id: 'torchspear', tab: 'gear', name: 'Torch-Spear', icon: '\uD83D\uDD25', tag: '22 DMG \u00B7 BURN \u00B7 GLOW', cost: { wood: 4, stone: 3, shards: 1 }, desc: 'Sets enemies ablaze. Emits an 85px personal glow.' },
  { id: 'halberd', tab: 'gear', name: 'Iron Halberd', icon: '\u2694\uFE0F', tag: '38 DMG \u00B7 WIDE CLEAVE', cost: { wood: 4, iron: 6, shards: 2 }, desc: '96px wide 110\u00B0 cleave, heavy knockback, 1.6x harvest.' },
  { id: 'flintbow', tab: 'gear', name: 'Flint Bow', icon: '\uD83C\uDFF9', tag: '24 DMG \u00B7 420px RANGE', cost: { wood: 5, stone: 3 }, desc: 'Infinite flint arrows. 12 stamina per shot.' },
  { id: 'emberbow', tab: 'gear', name: 'Ember Bow', icon: '\uD83C\uDFF9', tag: '40 DMG \u00B7 PIERCE \u00B7 FIRE', cost: { wood: 4, iron: 5, shards: 3 }, desc: 'Flaming arrows pierce 1 enemy and leave a burning trail.' },
  { id: 'skewer', tab: 'gear', name: 'Roast Skewer', icon: '\uD83C\uDF62', tag: '+30 HUNGER \u00B7 +18 HP', cost: { berries: 2 }, desc: 'Roast near the hearth or a pylon. Craft as many as you like.', repeat: true, needFire: true },
  { id: 'stew', tab: 'gear', name: 'Ember Stew', icon: '\uD83C\uDF72', tag: '+55 HUNGER \u00B7 +45 HP', cost: { berries: 3, shards: 1 }, desc: '+20% move speed for 20s. Needs the hearth.', repeat: true, needHearth: true },
  // BUILD
  { id: 'pylon', tab: 'build', name: 'Ember Pylon', icon: '\uD83D\uDD2E', tag: 'FIRELINE \u00B7 16-28 DPS', cost: { wood: 3, stone: 1 }, desc: 'Auto-links Firelines to the hearth and 3 nearest pylons within 220px.', structure: true },
  { id: 'barricade', tab: 'build', name: 'Timber Barricade', icon: '\uD83D\uDEE1\uFE0F', tag: '90 HP \u00B7 BLOCKS', cost: { wood: 4 }, desc: 'Blocks enemies. They attack it when they cannot pass.', structure: true },
  { id: 'wall', tab: 'build', name: 'Frost-Stone Wall', icon: '\uD83E\uDDF1', tag: '210 HP \u00B7 REFLECT 8', cost: { stone: 4, iron: 1 }, desc: 'Heavy fortification. Reflects 8 damage to melee attackers.', structure: true },
  { id: 'brazier', tab: 'build', name: 'Ember Brazier', icon: '\uD83C\uDF87', tag: 'AUTO-TURRET \u00B7 18 DMG', cost: { stone: 4, iron: 3, shards: 2 }, desc: 'Fires homing cinder bolts within 230px. Needs a fire connection.', structure: true },
  // CAMP
  { id: 'shelter', tab: 'camp', name: 'Lean-To Shelter', icon: '\u26FA', tag: '-20% FUEL BURN', cost: { wood: 8, stone: 4 }, desc: 'One only, within 150px of the hearth. Blocks blizzard chill, doubles regen.', camp: true },
  { id: 'hearth2', tab: 'camp', name: 'Hearth Tier 2', icon: '\uD83D\uDD25', tag: '+60px LIGHT \u00B7 130 FUEL', cost: { wood: 10, stone: 8, iron: 4 }, desc: 'Wider light, -35% pylon drain, Firelines 22 DPS.', camp: true, once: true },
  { id: 'hearth3', tab: 'camp', name: 'Hearth Tier 3', icon: '\uD83D\uDD25', tag: '+120px LIGHT \u00B7 160 FUEL', cost: { wood: 12, iron: 10, shards: 6 }, desc: 'Firelines 28 DPS. Unlocks the Dawn Spire.', camp: true, once: true, needTier: 2 },
  { id: 'spire', tab: 'camp', name: 'Dawn Spire', icon: '\u2600\uFE0F', tag: 'EARLY VICTORY', cost: { wood: 15, iron: 12, shards: 12 }, desc: 'Charges 0-100% over 35s. At 100% the dawn ignites: instant victory.', camp: true, once: true, needTier: 3 },
];
let structId = 1;
function canAfford(cost) {
  for (const k in cost) if ((S.inv[k] || 0) < cost[k]) return false;
  return true;
}
function pay(cost) { for (const k in cost) S.inv[k] -= cost[k]; }
function recipeById(id) { return RECIPES.find(r => r.id === id); }
function ownedGear(id) {
  if (id === 'pickaxe') return S.player.tool !== 'hatchet';
  if (id === 'torchspear') return S.player.melee === 'torchspear' || S.player.melee === 'halberd';
  if (id === 'halberd') return S.player.melee === 'halberd';
  if (id === 'flintbow') return !!S.player.bow;
  if (id === 'emberbow') return S.player.bow === 'emberbow';
  if (id === 'hearth2') return S.hearth.tier >= 2;
  if (id === 'hearth3') return S.hearth.tier >= 3;
  if (id === 'spire') return S.hearth.spireBuilt;
  if (id === 'shelter') return S.hearth.shelter;
  return false;
}
function craft(id) {
  const r = recipeById(id);
  if (!r || ownedGear(id)) return;
  if (r.needTier && S.hearth.tier < r.needTier) { toast('Needs Hearth Tier ' + r.needTier + ' first'); return; }
  if (r.needHearth && dist(S.player.x, S.player.y, CX, CY) > 130) { toast('Must stand near the hearth'); return; }
  if (r.needFire && !nearFire(S.player.x, S.player.y)) { toast('Needs firelight — stand near the hearth or a pylon'); return; }
  if (!canAfford(r.cost)) { toast('Not enough resources'); return; }
  if (r.camp) {
    if (r.id === 'shelter') {
      if (dist(S.player.x, S.player.y, CX, CY) > 150) { toast('Shelter must be built within 150px of the hearth'); return; }
      pay(r.cost); S.hearth.shelter = true;
      S.structures.push({ id: structId++, kind: 'shelter', x: S.player.x, y: S.player.y, hp: 160, maxHp: 160 });
      S.structuresBuilt++; S.stats.built++;
      toast('Lean-To Shelter raised \u2014 fuel burn -20%');
    } else if (r.id === 'hearth2') { pay(r.cost); S.hearth.tier = 2; S.hearth.maxFuel = 130; S.tiersUp++; toast('Hearth Tier 2 \u2014 light +60px, Firelines 22 DPS'); }
    else if (r.id === 'hearth3') { pay(r.cost); S.hearth.tier = 3; S.hearth.maxFuel = 160; S.tiersUp++; toast('Hearth Tier 3 \u2014 Dawn Spire unlocked'); }
    else if (r.id === 'spire') { pay(r.cost); S.hearth.spireBuilt = true; S.hearth.spire = 0; toast('Dawn Spire rising \u2014 it charges while fuel holds above 20'); }
    AU.sfx('craft');
    refreshFirelines();
    renderRecipes();
    return;
  }
  if (r.structure) {
    S.blueprint = r.id;
    if (r.id === 'pylon') S.hotbar = 3;
    else if (r.id === 'barricade' || r.id === 'wall') S.hotbar = 4;
    else if (r.id === 'brazier') S.hotbar = 5;
    toast('Blueprint: ' + r.name + ' \u2014 click to place, RMB to cancel');
    closeDrawer();
    renderHotbar();
    return;
  }
  pay(r.cost);
  if (r.id === 'pickaxe') S.player.tool = 'pickaxe';
  if (r.id === 'torchspear') S.player.melee = 'torchspear';
  if (r.id === 'halberd') S.player.melee = 'halberd';
  if (r.id === 'flintbow') S.player.bow = 'flintbow';
  if (r.id === 'emberbow') S.player.bow = 'emberbow';
  if (r.id === 'skewer') S.food.skewers++;
  if (r.id === 'stew') S.food.stews++;
  AU.sfx('craft');
  toast(r.name + ' crafted');
  renderRecipes(); renderHotbar();
}
function structureCost(kind) { return recipeById(kind).cost; }
function placeStructure(kind, x, y) {
  const cost = structureCost(kind);
  if (!canAfford(cost)) { toast('Not enough resources for ' + recipeById(kind).name); return false; }
  if (dist(x, y, CX, CY) > ARENA_R - 20) { toast('Too close to the chasm'); return false; }
  if (dist(x, y, S.player.x, S.player.y) > 520) { toast('Too far away \u2014 move closer'); return false; }
  for (const s of S.structures) if (dist(x, y, s.x, s.y) < 34) { toast('Too close to another structure'); return false; }
  if (dist(x, y, CX, CY) < 60) { toast('Too close to the hearth'); return false; }
  pay(cost);
  const hp = kind === 'pylon' ? 55 : kind === 'barricade' ? 90 : kind === 'wall' ? 210 : 110;
  S.structures.push({ id: structId++, kind, x, y, hp, maxHp: hp, cd: 0, rot: 0 });
  S.structuresBuilt++; S.stats.built++;
  if (kind === 'pylon') { S.stats.pylons++; AU.sfx('snap'); burst(x, y, 24, '#FFC24B', 260); addTrauma(0.28); }
  else AU.sfx('craft');
  refreshFirelines();
  renderHotbar();
  return true;
}

/* ---------------- tools & combat numbers ---------------- */
const TOOLS = {
  hatchet: { dmg: 12, cd: 0.42, reach: 54, vs: { pine: 1.0, apine: 1.0, basalt: 0.6, iron: 0.35, cairn: 0.7 } },
  pickaxe: { dmg: 14, cd: 0.48, reach: 56, vs: { pine: 0.5, apine: 0.5, basalt: 1.3, iron: 1.2, cairn: 1.4 } },
  torchspear: { dmg: 22, cd: 0.38, reach: 82, vs: { pine: 0.9, apine: 0.9, basalt: 0.8, iron: 0.6, cairn: 0.8 }, burn: true },
  halberd: { dmg: 38, cd: 0.46, reach: 96, vs: { pine: 1.6, apine: 1.6, basalt: 1.2, iron: 1.0, cairn: 1.2 }, arc: 1.9 },
};
function bestToolFor(nodeType) {
  const owned = ['hatchet'];
  if (S.player.tool === 'pickaxe') owned.push('pickaxe');
  if (S.player.melee === 'torchspear') owned.push('torchspear');
  if (S.player.melee === 'halberd') owned.push('halberd');
  let best = 'hatchet', bestV = -1;
  for (const t of owned) {
    const v = (TOOLS[t].vs[nodeType] || 0.5) * TOOLS[t].dmg;
    if (v > bestV) { bestV = v; best = t; }
  }
  return best;
}
function bestMelee() { return S.player.melee; }
function nodeYield(type) {
  switch (type) {
    case 'pine': return { wood: 4 };
    case 'apine': return { wood: 7 };
    case 'basalt': return { stone: 4 };
    case 'iron': return { iron: 3, stone: 2 };
    case 'cairn': return { shards: 2, stone: 3 };
    case 'bush': return { berries: 3 };
  }
  return {};
}
function swing() {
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
    const mult = tool.vs[target.type] || 0.5;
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
function angDiff(a, b) { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; }
function isThawed(node) {
  for (const l of firelinesCache) if (distToSegment(node.x, node.y, l.ax, l.ay, l.bx, l.by) <= 75) return true;
  return false;
}
function breakNode(n) {
  n.alive = false;
  const y = nodeYield(n.type);
  if (n.type === 'pine' || n.type === 'apine') S.stats.trees++;
  for (const k in y) {
    const count = y[k];
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      S.pickups.push({ kind: k, x: n.x, y: n.y, vx: Math.cos(a) * 90, vy: Math.sin(a) * 90, t: 0 });
    }
  }
  S.stats.gathered += Object.values(y).reduce((a, b) => a + b, 0);
  burst(n.x, n.y - 12, 12, n.type === 'pine' || n.type === 'apine' ? '#3B877A' : '#C4D7E8', 160);
  addFloat(n.x, n.y - 26, '+' + Object.entries(y).map(([k, v]) => v + ' ' + k).join(' '), '#FFE082');
}
function shootBow() {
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
function hurtEnemy(e, dmg, ang, kb, burn) {
  e.hp -= dmg;
  e.hitT = 0.075;
  e.kx = Math.cos(ang) * kb; e.ky = Math.sin(ang) * kb;
  if (burn) e.burnT = 2.5;
  addFloat(e.x, e.y - e.r - 6, '-' + Math.round(dmg), '#FF6B4A');
  if (e.hp <= 0) killEnemy(e, false);
}
function killEnemy(e, purged) {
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
      if (e.type === 'wisp' && Math.random() > 0.5) { /* no shard this time */ }
      else for (let i = 0; i < drops; i++) S.pickups.push({ kind: 'shards', x: e.x, y: e.y, vx: (Math.random() - 0.5) * 140, vy: (Math.random() - 0.5) * 140, t: 0 });
    }
  }
  burst(e.x, e.y, 14, '#0a0e1a', 120);
  burst(e.x, e.y, 6, '#5CE1E6', 180);
  if (e.type === 'warden') { S.score += 0; S.bossRef = null; }
  AU.sfx('die');
}
function hurtPlayer(dmg, cause) {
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
function eatBest() {
  const p = S.player;
  if (S.food.stews > 0) { S.food.stews--; p.hunger = clamp(p.hunger + 55, 0, 100); p.hp = clamp(p.hp + 45, 0, 100); p.warmth = clamp(p.warmth + 45, 0, 100); p.stewT = 20; toast('Ember Stew \u2014 warm, fed, swift'); }
  else if (S.food.skewers > 0) { S.food.skewers--; p.hunger = clamp(p.hunger + 30, 0, 100); p.hp = clamp(p.hp + 18, 0, 100); p.warmth = clamp(p.warmth + 18, 0, 100); toast('Roast Skewer \u2014 +30 hunger'); }
  else if (S.inv.berries > 0) { S.inv.berries--; p.hunger = clamp(p.hunger + 12, 0, 100); p.hp = clamp(p.hp + 3, 0, 100); p.warmth = clamp(p.warmth - 4, 0, 100); toast('Frostberry \u2014 cold, but food'); }
  else { toast('Nothing to eat \u2014 forage berries (E) or roast skewers'); return; }
  AU.sfx('eat');
}
function forage() {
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
function stokeOrRepair() {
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
function nova() {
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
function dash() {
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

/* ---------------- particles & floating text ---------------- */
function burst(x, y, n, color, speed) {
  for (let i = 0; i < n; i++) {
    if (S.particles.length >= 320) return;
    const a = Math.random() * Math.PI * 2, sp = speed * (0.3 + Math.random() * 0.7);
    S.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30, life: 0.3 + Math.random() * 0.5, max: 0.8, color, size: 2 + Math.random() * 3 });
  }
}
function addFloat(x, y, text, color) { S.floats.push({ x, y, text, color, life: 0.9 }); }
function addTrauma(v) { S.trauma = clamp(S.trauma + v, 0, 1); }
function toast(text) { S.toastText = text; S.toastT = 2.6; }
function banner(text) { S.bannerText = text; S.bannerT = 2.8; }

/* ---------------- enemies ---------------- */
const ENEMY_DEFS = {
  wisp:    { hp: 28,  speed: 135, dmg: 10, r: 12, score: 25, eyes: '#5CE1E6' },
  stalker: { hp: 68,  speed: 155, dmg: 18, r: 15, score: 60, eyes: '#FF4B6E' },
  snuffer: { hp: 95,  speed: 95,  dmg: 16, r: 17, score: 85, eyes: '#FF9F1C' },
  howler:  { hp: 75,  speed: 105, dmg: 14, r: 14, score: 95, eyes: '#4EF2FF' },
  warden:  { hp: 420, speed: 110, dmg: 28, r: 38, score: 600, eyes: '#FF3B66' },
};
function nightComp(day) {
  switch (day) {
    case 1: return { wisp: 6, stalker: 2, snuffer: 0, howler: 0, interval: 2.8 };
    case 2: return { wisp: 6, stalker: 4, snuffer: 2, howler: 0, interval: 2.1 };
    case 3: return { wisp: 6, stalker: 5, snuffer: 3, howler: 2, interval: 1.6 };
    case 4: return { wisp: 8, stalker: 6, snuffer: 4, howler: 3, interval: 1.25 };
    default: return { wisp: 10, stalker: 6, snuffer: 5, howler: 4, interval: 1.1 };
  }
}
function spawnEnemy(type) {
  const def = ENEMY_DEFS[type];
  const a = Math.random() * Math.PI * 2;
  const r = 950 + Math.random() * 150;
  const x = clamp(CX + Math.cos(a) * r, CX - ARENA_R + 30, CX + ARENA_R - 30);
  const y = clamp(CY + Math.sin(a) * r, CY - ARENA_R + 30, CY + ARENA_R - 30);
  const e = { type, x, y, hp: def.hp * (1 + 0.12 * Math.max(0, S.day - 5)), maxHp: def.hp, speed: def.speed, dmg: def.dmg, r: def.r,
    kx: 0, ky: 0, hitT: 0, burnT: 0, state: 'seek', stateT: 0, atkCd: 0, teleT: 0, teleX: 0, teleY: 0, wob: Math.random() * 6.28, slamT: 6, summonT: 9, dead: false };
  S.enemies.push(e);
  return e;
}
function buildSpawnQueue() {
  const c = nightComp(S.day);
  const q = [];
  for (const t of ['wisp', 'stalker', 'snuffer', 'howler']) for (let i = 0; i < c[t]; i++) q.push(t);
  // shuffle
  for (let i = q.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [q[i], q[j]] = [q[j], q[i]]; }
  S.spawnQueue = q; S.spawnT = 0.5; S.nightSpawned = 0;
  S.wardenSpawned = false;
  if (S.day >= 5) S.spawnQueue.push('warden');
}
function updateEnemies(dt) {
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
        if (Math.random() < dt * 8) burst(e.x, e.y, 2, '#FF8C24', 90);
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
function updateProjectiles(dt) {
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

/* ---------------- day / night cycle ---------------- */
function phaseOf(dayT, day) {
  const nightLen = day >= 5 ? 30 : 25;
  if (dayT < DAY_DUSK_AT) return 'day';
  if (dayT < DAY_NIGHT_AT) return 'dusk';
  return 'night';
}
function dayLength(day) { return DAY_DUSK_AT + 15 + (day >= 5 ? 30 : 25); }
function updateCycle(dt) {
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
    if (S.blizzardNext <= 0) { S.blizzardT = 12; S.blizzardNext = 30 + Math.random() * 20; banner('BLIZZARD SQUALL'); }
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
    // regrowth
    let regrown = 0;
    for (const n of S.nodes) if (!n.alive && n.type === 'bush' && Math.random() < 0.25) { n.alive = true; n.hp = n.maxHp; regrown++; }
    for (let i = 0; i < 4; i++) placeNode(S, Math.random, 'pine', 260, 620, 30);
    for (let i = 0; i < 2; i++) placeNode(S, Math.random, Math.random() < 0.5 ? 'basalt' : 'iron', 620, 1060, 40);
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
function dawnPurge() {
  let n = 0;
  for (const e of S.enemies) { if (!e.dead) { killEnemy(e, true); n++; } }
  S.enemies = [];
  if (n > 0) banner('DAWN PURGE \u2014 ' + n + ' SHADES VAPORIZED');
  burst(CX, CY, 40, '#FFD56B', 500);
  addTrauma(0.6);
}

/* ---------------- vitals ---------------- */
function updateVitals(dt) {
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
function moving() {
  return keys['w'] || keys['a'] || keys['s'] || keys['d'] || keys['arrowup'] || keys['arrowdown'] || keys['arrowleft'] || keys['arrowright'];
}

/* ---------------- score / win / lose ---------------- */
function liveScore() {
  let s = 250 * (S.day - 1) + Math.floor(S.dayT * 2);
  s += 25 * S.kills.wisp + 60 * S.kills.stalker + 85 * S.kills.snuffer + 95 * S.kills.howler + 600 * S.kills.warden;
  s += 75 * S.purgeCount;
  s += 40 * S.maxLines;
  s += 50 * S.structuresBuilt + 300 * S.tiersUp;
  if (S.won) s += S.winKind === 'spire' ? 2500 : 1500;
  return s;
}
function rankFor(score) {
  if (score >= 7500) return 'S+';
  if (score >= 5000) return 'S';
  if (score >= 3000) return 'A';
  if (score >= 1500) return 'B';
  return 'C';
}
function breakdown() {
  const rows = [
    ['Days Survived', 250 * (S.day - 1) + Math.floor(S.dayT * 2)],
    ['Shades Vanquished', 25 * S.kills.wisp + 60 * S.kills.stalker + 85 * S.kills.snuffer + 95 * S.kills.howler + 600 * S.kills.warden],
    ['Dawn Purges (' + S.purgeCount + ')', 75 * S.purgeCount],
    ['Peak Firelines (' + S.maxLines + ')', 40 * S.maxLines],
    ['Structures & Upgrades', 50 * S.structuresBuilt + 300 * S.tiersUp],
  ];
  if (S.won) rows.push([S.winKind === 'spire' ? 'Dawn Spire Victory' : 'Day 6 Sunrise Victory', S.winKind === 'spire' ? 2500 : 1500]);
  return rows;
}
function gameOver(cause) {
  if (S.mode !== 'play') return;
  S.mode = 'over'; S.won = false; S.overCause = cause;
  S.score = liveScore();
  saveHigh();
  AU.sfx('die');
  showEnd(false);
}
function victory(kind) {
  if (S.mode !== 'play') return;
  S.mode = 'win'; S.won = true; S.winKind = kind;
  S.score = liveScore();
  saveHigh();
  AU.sfx('chime');
  showEnd(true);
}
function saveHigh() {
  try {
    const prev = parseInt(localStorage.getItem('cinderkeep_highscore') || '0', 10);
    S.high = Math.max(prev, S.score);
    localStorage.setItem('cinderkeep_highscore', String(S.high));
    S.isNewBest = S.score >= prev && S.score > 0;
  } catch (e) { S.high = S.score; S.isNewBest = false; }
}
function loadHigh() {
  try { return parseInt(localStorage.getItem('cinderkeep_highscore') || '0', 10); } catch (e) { return 0; }
}

/* ---------------- demo hooks ---------------- */
function buildCampWorld(S) {
  // pre-built diamond camp used for the title backdrop and ?demo=action
  genWorld(S);
  const spots = [[150, 0], [0, 150], [-150, 0], [0, -150]];
  for (const [dx, dy] of spots) {
    S.structures.push({ id: structId++, kind: 'pylon', x: CX + dx, y: CY + dy, hp: 55, maxHp: 55, cd: 0, rot: 0 });
  }
  S.structures.push({ id: structId++, kind: 'wall', x: CX + 320, y: CY + 60, hp: 210, maxHp: 210, cd: 0, rot: 0 });
  S.structures.push({ id: structId++, kind: 'wall', x: CX - 320, y: CY - 60, hp: 210, maxHp: 210, cd: 0, rot: 0 });
  S.structures.push({ id: structId++, kind: 'brazier', x: CX + 90, y: CY + 150, hp: 110, maxHp: 110, cd: 0, rot: 0 });
  S.structures.push({ id: structId++, kind: 'shelter', x: CX - 90, y: CY + 120, hp: 160, maxHp: 160 });
  S.structuresBuilt = 8; S.stats.built = 8; S.stats.pylons = 4;
  S.hearth.tier = 2; S.hearth.maxFuel = 130; S.hearth.fuel = 82; S.hearth.shelter = true; S.tiersUp = 1;
  refreshFirelines();
}
function applyDemo(demo) {
  if (demo === 'action') {
    S = freshState(1337); S.high = loadHigh(); buildCampWorld(S);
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
    S = freshState(42); S.high = loadHigh(); genWorld(S); refreshFirelines();
    S.mode = 'play';
    return true;
  }
  if (demo === 'gameover') {
    S = freshState(1337); S.high = loadHigh(); buildCampWorld(S);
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
    S = freshState(7); S.high = loadHigh(); buildCampWorld(S);
    S.day = 6; S.dayT = 2; S.phase = 'day';
    S.mode = 'play';
    S.score = 6420; S.won = true; S.winKind = 'sunrise';
    S.mode = 'win';
    showEnd(true, { score: 6420, rank: 'S', time: '07:30', trees: 34, pylons: 12, rows: [['Days Survived', 1250], ['Shades Vanquished', 2250], ['Dawn Purges', 600], ['Peak Firelines (7)', 280], ['Structures & Upgrades', 540], ['Day 6 Sunrise Victory', 1500]] });
    return true;
  }
  return false;
}

/* ---------------- palette blending ---------------- */
let curPal = null;
function targetPal() {
  if (S.phase === 'day') return PALS.day;
  if (S.phase === 'dusk') return PALS.dusk;
  return PALS.night;
}
function blendedPal(dt) {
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

/* ---------------- rendering ---------------- */
let camX = CX, camY = CY;
function render(dt) {
  const W = canvas.width / devicePixelRatio, H = canvas.height / devicePixelRatio;
  const p = S.player;
  // camera follows player with trauma shake
  const tx = clamp(p.x - W / 2, CX - ARENA_R - 80, CX + ARENA_R + 80 - W) + (W > WORLD ? (W - WORLD) / 2 - (p.x - W / 2) : 0);
  const ty = clamp(p.y - H / 2, CY - ARENA_R - 80, CY + ARENA_R + 80 - H) + (H > WORLD ? (H - WORLD) / 2 - (p.y - H / 2) : 0);
  camX = lerp(camX, clamp(p.x - W / 2, 0, WORLD - W), 0.12);
  camY = lerp(camY, clamp(p.y - H / 2, 0, WORLD - H), 0.12);
  if (W >= WORLD) camX = (WORLD - W) / 2;
  if (H >= WORLD) camY = (WORLD - H) / 2;
  const sh = S.trauma * S.trauma * 14;
  const shX = (Math.random() - 0.5) * sh, shY = (Math.random() - 0.5) * sh;
  ctx2d.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  ctx2d.clearRect(0, 0, W, H);
  ctx2d.save();
  ctx2d.translate(-camX + shX, -camY + shY);
  const pal = blendedPal(dt);
  drawGround(pal);
  drawFirelinesUnder(pal);
  drawEntities(pal, dt);
  ctx2d.restore();
  drawLighting(pal, W, H);
  ctx2d.save();
  ctx2d.translate(-camX + shX, -camY + shY);
  drawWorldUI(dt);
  ctx2d.restore();
  drawVignette(W, H);
}
function drawGround(pal) {
  ctx2d.fillStyle = rgbStr(pal.ground);
  ctx2d.fillRect(camX - 20, camY - 20, canvas.width / devicePixelRatio + 40, canvas.height / devicePixelRatio + 40);
  // chasm ring beyond arena
  ctx2d.beginPath();
  ctx2d.arc(CX, CY, ARENA_R + 260, 0, Math.PI * 2);
  ctx2d.arc(CX, CY, ARENA_R, 0, Math.PI * 2, true);
  ctx2d.fillStyle = rgbStr(pal.crack);
  ctx2d.fill();
  ctx2d.strokeStyle = rgbStr(pal.accent);
  ctx2d.lineWidth = 3;
  ctx2d.beginPath(); ctx2d.arc(CX, CY, ARENA_R, 0, Math.PI * 2); ctx2d.stroke();
  // snow drifts
  ctx2d.fillStyle = rgbStr(pal.accent, 0.8);
  for (const d of S.drifts) {
    ctx2d.beginPath();
    ctx2d.ellipse(d.x, d.y, d.rx, d.ry, d.rot, 0, Math.PI * 2);
    ctx2d.fill();
  }
  // obsidian cracks
  ctx2d.strokeStyle = rgbStr(pal.crack, 0.9);
  ctx2d.lineWidth = 1.5;
  for (const c of S.cracks) {
    ctx2d.beginPath();
    ctx2d.moveTo(c[0][0], c[0][1]);
    for (let i = 1; i < c.length; i++) ctx2d.lineTo(c[i][0], c[i][1]);
    ctx2d.stroke();
  }
  // hearth scorch ring
  ctx2d.beginPath();
  ctx2d.arc(CX, CY, 46, 0, Math.PI * 2);
  ctx2d.fillStyle = 'rgba(20,10,8,0.5)';
  ctx2d.fill();
}
function drawFirelinesUnder(pal) {
  if (!firelinesCache.length || S.hearth.fuel <= 10) return;
  const t = S.time;
  for (const l of firelinesCache) {
    // thawed ground halo
    ctx2d.strokeStyle = 'rgba(255,140,36,0.10)';
    ctx2d.lineWidth = 26;
    ctx2d.beginPath(); ctx2d.moveTo(l.ax, l.ay); ctx2d.lineTo(l.bx, l.by); ctx2d.stroke();
    // halo
    ctx2d.strokeStyle = 'rgba(255,140,36,0.45)';
    ctx2d.lineWidth = 10;
    ctx2d.beginPath(); ctx2d.moveTo(l.ax, l.ay); ctx2d.lineTo(l.bx, l.by); ctx2d.stroke();
    // animated flame core (sine wave)
    ctx2d.strokeStyle = FIRE.lineCore;
    ctx2d.lineWidth = 2.5;
    ctx2d.beginPath();
    const segs = 12;
    for (let i = 0; i <= segs; i++) {
      const f = i / segs;
      const x = lerp(l.ax, l.bx, f), y = lerp(l.ay, l.by, f);
      const nx = -(l.by - l.ay), ny = (l.bx - l.ax);
      const nl = Math.hypot(nx, ny) || 1;
      const off = Math.sin(f * 9 + t * 9) * 3;
      const px = x + nx / nl * off, py = y + ny / nl * off;
      if (i === 0) ctx2d.moveTo(px, py); else ctx2d.lineTo(px, py);
    }
    ctx2d.stroke();
    // travelling embers
    for (let i = 0; i < 3; i++) {
      const f = ((t * 0.25 + i / 3) % 1);
      ctx2d.fillStyle = '#FFE89E';
      ctx2d.beginPath();
      ctx2d.arc(lerp(l.ax, l.bx, f), lerp(l.ay, l.by, f), 2, 0, Math.PI * 2);
      ctx2d.fill();
    }
  }
}
function drawEntities(pal, dt) {
  const items = [];
  for (const n of S.nodes) if (n.alive) items.push({ y: n.y, k: 'node', o: n });
  for (const s of S.structures) items.push({ y: s.y, k: 'struct', o: s });
  for (const pk of S.pickups) items.push({ y: pk.y, k: 'pickup', o: pk });
  for (const e of S.enemies) items.push({ y: e.y, k: 'enemy', o: e });
  items.push({ y: S.player.y, k: 'player', o: S.player });
  // hearth is a structure-like draw, sorted by its y
  items.push({ y: CY, k: 'hearth', o: null });
  items.sort((a, b) => a.y - b.y);
  for (const it of items) {
    if (it.k === 'node') drawNode(it.o, pal);
    else if (it.k === 'struct') drawStructure(it.o, pal);
    else if (it.k === 'pickup') drawPickup(it.o);
    else if (it.k === 'enemy') drawEnemy(it.o, pal);
    else if (it.k === 'player') drawPlayer(it.o, pal);
    else if (it.k === 'hearth') drawHearth(pal);
  }
  // projectiles + orbs on top
  for (const pr of S.projectiles) {
    ctx2d.strokeStyle = pr.ember ? '#FFB347' : '#D8C9A3';
    ctx2d.lineWidth = pr.ember ? 3 : 2;
    ctx2d.beginPath();
    ctx2d.moveTo(pr.x - pr.vx * 0.02, pr.y - pr.vy * 0.02);
    ctx2d.lineTo(pr.x, pr.y);
    ctx2d.stroke();
  }
  for (const o of S.orbs) {
    ctx2d.fillStyle = '#4EF2FF';
    ctx2d.beginPath(); ctx2d.arc(o.x, o.y, 7, 0, Math.PI * 2); ctx2d.fill();
    ctx2d.fillStyle = 'rgba(78,242,255,0.35)';
    ctx2d.beginPath(); ctx2d.arc(o.x, o.y, 12, 0, Math.PI * 2); ctx2d.fill();
  }
  // blueprint ghost + placement preview
  if (S.blueprint && S.mode === 'play') {
    const gx = mouse.wx, gy = mouse.wy;
    ctx2d.globalAlpha = 0.55;
    drawStructureGhost(S.blueprint, gx, gy);
    ctx2d.globalAlpha = 1;
    // dashed tether preview to nearest link point
    let link = null, ld = 1e9;
    const pts = [{ x: CX, y: CY }];
    for (const s of S.structures) if (s.kind === 'pylon') pts.push(s);
    for (const pt of pts) { const d = dist(gx, gy, pt.x, pt.y); if (d < ld) { ld = d; link = pt; } }
    if (link) {
      ctx2d.strokeStyle = ld <= TETHER ? '#FFD56B' : 'rgba(255,213,107,0.4)';
      ctx2d.setLineDash([6, 6]);
      ctx2d.lineWidth = 2;
      ctx2d.beginPath(); ctx2d.moveTo(link.x, link.y); ctx2d.lineTo(gx, gy); ctx2d.stroke();
      ctx2d.setLineDash([]);
    }
  }
}
function shadow(x, y, rx, ry) {
  ctx2d.fillStyle = 'rgba(5,8,18,0.42)';
  ctx2d.beginPath(); ctx2d.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx2d.fill();
}
function drawNode(n, pal) {
  const flash = n.hitT > 0;
  shadow(n.x, n.y + 4, 16, 6);
  ctx2d.save();
  if (n.lean) { ctx2d.translate(n.x, n.y); ctx2d.rotate(Math.sin(n.leanDir) * n.lean * 0.4); ctx2d.translate(-n.x, -n.y); }
  if (flash) ctx2d.globalAlpha = 0.85;
  if (n.type === 'pine' || n.type === 'apine') {
    const big = n.type === 'apine';
    const sway = Math.sin(S.time * 1.8 + n.sway) * 0.05;
    ctx2d.fillStyle = rgbStr(pal.trunk);
    ctx2d.fillRect(n.x - 3, n.y - 8, 6, 14);
    const tiers = [[-16, 10], [-26, 22], [-34, 34]];
    for (let i = 0; i < 3; i++) {
      const [w, h] = tiers[i];
      const ww = w * (big ? 1.25 : 1), hh = h * (big ? 1.2 : 1);
      ctx2d.fillStyle = rgbStr(pal.pine[0]);
      ctx2d.beginPath();
      ctx2d.moveTo(n.x + Math.sin(sway + i) * 2, n.y - 34 - i * 12 - hh * 0.4);
      ctx2d.lineTo(n.x + ww, n.y - 6 - i * 10);
      ctx2d.lineTo(n.x - ww, n.y - 6 - i * 10);
      ctx2d.closePath(); ctx2d.fill();
      // snow cap
      ctx2d.fillStyle = 'rgba(220,232,245,0.85)';
      ctx2d.beginPath();
      ctx2d.moveTo(n.x + Math.sin(sway + i) * 2, n.y - 34 - i * 12 - hh * 0.4);
      ctx2d.lineTo(n.x + ww * 0.35, n.y - 14 - i * 10);
      ctx2d.lineTo(n.x - ww * 0.35, n.y - 14 - i * 10);
      ctx2d.closePath(); ctx2d.fill();
    }
    ctx2d.fillStyle = rgbStr(pal.pine[1]);
    ctx2d.beginPath();
    ctx2d.moveTo(n.x, n.y - 52 - (big ? 8 : 0));
    ctx2d.lineTo(n.x + 8, n.y - 34);
    ctx2d.lineTo(n.x - 8, n.y - 34);
    ctx2d.closePath(); ctx2d.fill();
  } else if (n.type === 'basalt' || n.type === 'iron' || n.type === 'cairn') {
    const thawed = n.type === 'iron' && isThawed(n);
    ctx2d.fillStyle = rgbStr(pal.rock[0]);
    ctx2d.beginPath();
    ctx2d.moveTo(n.x - 16, n.y + 6); ctx2d.lineTo(n.x - 10, n.y - 14); ctx2d.lineTo(n.x + 6, n.y - 18);
    ctx2d.lineTo(n.x + 16, n.y - 4); ctx2d.lineTo(n.x + 10, n.y + 8); ctx2d.lineTo(n.x - 8, n.y + 10);
    ctx2d.closePath(); ctx2d.fill();
    ctx2d.fillStyle = rgbStr(pal.rock[1]);
    ctx2d.beginPath();
    ctx2d.moveTo(n.x - 10, n.y - 14); ctx2d.lineTo(n.x + 6, n.y - 18); ctx2d.lineTo(n.x + 2, n.y - 6); ctx2d.lineTo(n.x - 6, n.y - 6);
    ctx2d.closePath(); ctx2d.fill();
    if (n.type === 'iron') {
      ctx2d.fillStyle = rgbStr(pal.iron[0], thawed ? 0.95 : 0.55);
      for (let i = 0; i < 3; i++) {
        const ox = -8 + i * 8;
        ctx2d.beginPath();
        ctx2d.moveTo(n.x + ox - 3, n.y - 6);
        ctx2d.lineTo(n.x + ox, n.y - (thawed ? 12 : 20) - i * 2);
        ctx2d.lineTo(n.x + ox + 3, n.y - 6);
        ctx2d.closePath(); ctx2d.fill();
      }
    }
    if (n.type === 'cairn') {
      ctx2d.fillStyle = 'rgba(150,90,255,0.5)';
      ctx2d.beginPath(); ctx2d.arc(n.x, n.y - 8, 4 + Math.sin(S.time * 3) * 1, 0, Math.PI * 2); ctx2d.fill();
    }
  } else if (n.type === 'bush') {
    ctx2d.fillStyle = '#1F5C58';
    ctx2d.beginPath(); ctx2d.arc(n.x - 8, n.y, 10, 0, Math.PI * 2); ctx2d.arc(n.x + 8, n.y, 10, 0, Math.PI * 2); ctx2d.arc(n.x, n.y - 8, 11, 0, Math.PI * 2); ctx2d.fill();
    ctx2d.fillStyle = rgbStr(pal.berry);
    for (let i = 0; i < 5; i++) {
      const a = i * 1.26 + n.sway;
      ctx2d.beginPath(); ctx2d.arc(n.x + Math.cos(a) * 9, n.y - 4 + Math.sin(a) * 6, 3, 0, Math.PI * 2); ctx2d.fill();
    }
  }
  ctx2d.restore();
  // hp bar when damaged
  if (n.hp < n.maxHp && n.type !== 'bush') {
    ctx2d.fillStyle = 'rgba(10,13,24,0.8)';
    ctx2d.fillRect(n.x - 16, n.y - 58, 32, 4);
    ctx2d.fillStyle = '#7AE582';
    ctx2d.fillRect(n.x - 16, n.y - 58, 32 * (n.hp / n.maxHp), 4);
  }
}
function drawHearth(pal) {
  shadow(CX, CY + 10, 34, 10);
  // ring of 8 stones
  ctx2d.fillStyle = rgbStr(pal.rock[0]);
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2;
    ctx2d.beginPath();
    ctx2d.arc(CX + Math.cos(a) * 30, CY + Math.sin(a) * 30, 7, 0, Math.PI * 2);
    ctx2d.fill();
  }
  const fuel = S.hearth.fuel / S.hearth.maxFuel;
  const flameH = 12 + fuel * 44 + Math.sin(S.time * 11) * 3;
  if (S.hearth.fuel > 0) {
    // layered flame tongues
    for (let i = 0; i < 5; i++) {
      const w = 16 - i * 2.4, h = flameH * (1 - i * 0.14);
      const sway = Math.sin(S.time * (7 + i) + i * 1.3) * 3;
      ctx2d.fillStyle = i < 2 ? FIRE.core : i < 4 ? FIRE.glow : FIRE.ember;
      ctx2d.beginPath();
      ctx2d.moveTo(CX - w / 2 + sway * 0.4, CY + 4);
      ctx2d.quadraticCurveTo(CX - w / 2 + sway, CY - h * 0.6, CX + sway, CY - h);
      ctx2d.quadraticCurveTo(CX + w / 2 + sway, CY - h * 0.6, CX + w / 2 + sway * 0.4, CY + 4);
      ctx2d.closePath(); ctx2d.fill();
    }
    // embers
    for (let i = 0; i < 6; i++) {
      const f = ((S.time * 0.4 + i / 6) % 1);
      ctx2d.fillStyle = 'rgba(255,150,40,' + (1 - f) + ')';
      ctx2d.beginPath();
      ctx2d.arc(CX + Math.sin(i * 7 + S.time * 2) * 14 * f, CY - 10 - f * 46, 1.6, 0, Math.PI * 2);
      ctx2d.fill();
    }
  } else {
    ctx2d.fillStyle = 'rgba(60,30,20,0.9)';
    ctx2d.beginPath(); ctx2d.arc(CX, CY, 8, 0, Math.PI * 2); ctx2d.fill();
  }
  // spire
  if (S.hearth.spireBuilt) {
    ctx2d.strokeStyle = '#FFD56B';
    ctx2d.lineWidth = 3;
    ctx2d.beginPath(); ctx2d.moveTo(CX - 8, CY - 8); ctx2d.lineTo(CX, CY - 58); ctx2d.lineTo(CX + 8, CY - 8); ctx2d.stroke();
    ctx2d.fillStyle = '#FFE89E';
    ctx2d.beginPath(); ctx2d.arc(CX, CY - 62, 4 + S.hearth.spire / 25, 0, Math.PI * 2); ctx2d.fill();
    // charge ring
    ctx2d.strokeStyle = 'rgba(255,213,107,0.7)';
    ctx2d.lineWidth = 2;
    ctx2d.beginPath(); ctx2d.arc(CX, CY - 30, 22, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * S.hearth.spire / 100); ctx2d.stroke();
  }
  // fuel ticks
  ctx2d.fillStyle = 'rgba(255,244,194,0.9)';
  ctx2d.font = '700 11px ui-monospace, Consolas, monospace';
  ctx2d.textAlign = 'center';
  ctx2d.fillText('FUEL ' + Math.round(S.hearth.fuel) + '/' + S.hearth.maxFuel, CX, CY + 46);
}
function drawStructure(s, pal) {
  shadow(s.x, s.y + 4, 14, 5);
  if (s.kind === 'pylon') {
    ctx2d.fillStyle = '#2A2226';
    ctx2d.beginPath();
    ctx2d.moveTo(s.x - 6, s.y + 10); ctx2d.lineTo(s.x - 3, s.y - 16); ctx2d.lineTo(s.x + 3, s.y - 16); ctx2d.lineTo(s.x + 6, s.y + 10);
    ctx2d.closePath(); ctx2d.fill();
    ctx2d.strokeStyle = '#FFE29A'; ctx2d.lineWidth = 1;
    ctx2d.stroke();
    const a = S.time * 2.2;
    ctx2d.save();
    ctx2d.translate(s.x, s.y - 24);
    ctx2d.rotate(a);
    ctx2d.fillStyle = s.hp > 0 ? '#FF9429' : '#555';
    ctx2d.beginPath(); ctx2d.moveTo(0, -7); ctx2d.lineTo(5, 0); ctx2d.lineTo(0, 7); ctx2d.lineTo(-5, 0); ctx2d.closePath(); ctx2d.fill();
    ctx2d.restore();
    ctx2d.fillStyle = 'rgba(255,150,40,0.5)';
    ctx2d.beginPath(); ctx2d.arc(s.x, s.y - 24, 10 + Math.sin(S.time * 5) * 1.5, 0, Math.PI * 2); ctx2d.fill();
  } else if (s.kind === 'barricade') {
    ctx2d.fillStyle = '#6B442A';
    ctx2d.fillRect(s.x - 22, s.y - 8, 44, 12);
    ctx2d.fillStyle = '#8a5a2b';
    ctx2d.fillRect(s.x - 22, s.y - 8, 44, 4);
    ctx2d.strokeStyle = '#3B211B'; ctx2d.lineWidth = 1;
    for (let i = -1; i <= 1; i++) { ctx2d.beginPath(); ctx2d.moveTo(s.x + i * 12, s.y - 8); ctx2d.lineTo(s.x + i * 12, s.y + 4); ctx2d.stroke(); }
  } else if (s.kind === 'wall') {
    ctx2d.fillStyle = rgbStr(pal.rock[0]);
    ctx2d.fillRect(s.x - 24, s.y - 16, 48, 20);
    ctx2d.fillStyle = rgbStr(pal.rock[1]);
    ctx2d.fillRect(s.x - 24, s.y - 16, 48, 5);
    ctx2d.strokeStyle = 'rgba(10,14,26,0.6)';
    ctx2d.beginPath(); ctx2d.moveTo(s.x, s.y - 16); ctx2d.lineTo(s.x, s.y + 4); ctx2d.stroke();
  } else if (s.kind === 'brazier') {
    ctx2d.fillStyle = '#3A3340';
    ctx2d.beginPath(); ctx2d.moveTo(s.x - 8, s.y + 8); ctx2d.lineTo(s.x - 4, s.y - 10); ctx2d.lineTo(s.x + 4, s.y - 10); ctx2d.lineTo(s.x + 8, s.y + 8); ctx2d.closePath(); ctx2d.fill();
    ctx2d.fillStyle = FIRE.glow;
    ctx2d.beginPath(); ctx2d.arc(s.x, s.y - 14, 5 + Math.sin(S.time * 9) * 1.2, 0, Math.PI * 2); ctx2d.fill();
  } else if (s.kind === 'shelter') {
    ctx2d.fillStyle = '#5a3a22';
    ctx2d.beginPath(); ctx2d.moveTo(s.x - 26, s.y + 10); ctx2d.lineTo(s.x - 26, s.y - 12); ctx2d.lineTo(s.x + 26, s.y - 12); ctx2d.lineTo(s.x + 26, s.y + 10); ctx2d.closePath(); ctx2d.fill();
    ctx2d.fillStyle = '#7a5230';
    ctx2d.beginPath(); ctx2d.moveTo(s.x - 30, s.y - 10); ctx2d.lineTo(s.x, s.y - 26); ctx2d.lineTo(s.x + 30, s.y - 10); ctx2d.closePath(); ctx2d.fill();
  }
  if (s.hp < s.maxHp) {
    ctx2d.fillStyle = 'rgba(10,13,24,0.8)';
    ctx2d.fillRect(s.x - 16, s.y - 34, 32, 4);
    ctx2d.fillStyle = '#FF9A2E';
    ctx2d.fillRect(s.x - 16, s.y - 34, 32 * (s.hp / s.maxHp), 4);
  }
}
function drawStructureGhost(kind, x, y) {
  ctx2d.strokeStyle = '#FFD56B';
  ctx2d.lineWidth = 1.5;
  ctx2d.setLineDash([4, 4]);
  if (kind === 'pylon') { ctx2d.strokeRect(x - 8, y - 26, 16, 36); }
  else if (kind === 'barricade') { ctx2d.strokeRect(x - 22, y - 8, 44, 12); }
  else if (kind === 'wall') { ctx2d.strokeRect(x - 24, y - 16, 48, 20); }
  else if (kind === 'brazier') { ctx2d.strokeRect(x - 10, y - 20, 20, 28); }
  ctx2d.setLineDash([]);
  const cost = structureCost(kind);
  ctx2d.fillStyle = '#FFE29A';
  ctx2d.font = '700 11px ui-monospace, Consolas, monospace';
  ctx2d.textAlign = 'center';
  ctx2d.fillText(Object.entries(cost).map(([k, v]) => v + ' ' + k).join(' + '), x, y - 32);
}
function drawPickup(pk) {
  const bob = Math.sin(S.time * 5 + pk.x) * 2;
  ctx2d.fillStyle = '#FFE29A';
  ctx2d.beginPath(); ctx2d.arc(pk.x, pk.y - 4 + bob, 4, 0, Math.PI * 2); ctx2d.fill();
  ctx2d.fillStyle = pk.kind === 'wood' ? '#8a5a2b' : pk.kind === 'stone' ? '#7C8FA6' : pk.kind === 'iron' ? '#7BE0F5' : pk.kind === 'berries' ? '#FF4D79' : '#B388FF';
  ctx2d.beginPath(); ctx2d.arc(pk.x, pk.y - 4 + bob, 2.5, 0, Math.PI * 2); ctx2d.fill();
}
function drawEnemy(e, pal) {
  shadow(e.x, e.y + e.r * 0.6, e.r, e.r * 0.35);
  const def = ENEMY_DEFS[e.type];
  // telegraphs
  if (e.state === 'tele' || e.state === 'channel') {
    ctx2d.strokeStyle = e.type === 'howler' ? 'rgba(78,242,255,0.8)' : 'rgba(255,59,102,0.85)';
    ctx2d.lineWidth = 2;
    ctx2d.setLineDash([5, 5]);
    ctx2d.beginPath(); ctx2d.moveTo(e.x, e.y); ctx2d.lineTo(e.teleX || S.player.x, e.teleY || S.player.y); ctx2d.stroke();
    ctx2d.setLineDash([]);
    if (e.type === 'howler') {
      ctx2d.beginPath(); ctx2d.arc(e.x, e.y, 14 + (0.75 - e.stateT) * 10, 0, Math.PI * 2);
      ctx2d.strokeStyle = 'rgba(78,242,255,0.7)'; ctx2d.stroke();
    }
  }
  if (e.state === 'slam') {
    ctx2d.beginPath(); ctx2d.arc(e.teleX, e.teleY, 180, 0, Math.PI * 2);
    ctx2d.strokeStyle = 'rgba(255,59,102,0.7)'; ctx2d.lineWidth = 3; ctx2d.stroke();
  }
  // blob body: wobbling polygon
  ctx2d.fillStyle = e.hitT > 0 ? '#FFFFFF' : '#090B14';
  ctx2d.beginPath();
  const verts = e.type === 'warden' ? 8 : 7;
  for (let i = 0; i <= verts; i++) {
    const a = i / verts * Math.PI * 2;
    const rr = e.r * (1 + Math.sin(e.wob + i * 1.7) * 0.12);
    const px = e.x + Math.cos(a) * rr, py = e.y + Math.sin(a) * rr * 0.9 - (e.type === 'warden' ? 6 : 0);
    if (i === 0) ctx2d.moveTo(px, py); else ctx2d.lineTo(px, py);
  }
  ctx2d.closePath(); ctx2d.fill();
  ctx2d.strokeStyle = 'rgba(10,14,26,0.9)'; ctx2d.lineWidth = 1.5; ctx2d.stroke();
  // horns for warden / stalker
  if (e.type === 'warden' || e.type === 'stalker') {
    ctx2d.strokeStyle = '#1a1020'; ctx2d.lineWidth = 3;
    ctx2d.beginPath(); ctx2d.moveTo(e.x - e.r * 0.6, e.y - e.r * 0.6); ctx2d.lineTo(e.x - e.r * 0.9, e.y - e.r * 1.3); ctx2d.stroke();
    ctx2d.beginPath(); ctx2d.moveTo(e.x + e.r * 0.6, e.y - e.r * 0.6); ctx2d.lineTo(e.x + e.r * 0.9, e.y - e.r * 1.3); ctx2d.stroke();
  }
  // snuffer shell
  if (e.type === 'snuffer') {
    ctx2d.strokeStyle = '#FF9F1C';
    ctx2d.lineWidth = 2;
    ctx2d.beginPath(); ctx2d.arc(e.x, e.y, e.r * 0.7, 0, Math.PI * 2); ctx2d.stroke();
  }
  // eyes (drawn bright so they read through darkness)
  const eyeY = e.y - e.r * 0.15;
  const flash = e.state === 'flash';
  ctx2d.fillStyle = flash ? '#FFFFFF' : def.eyes;
  ctx2d.beginPath(); ctx2d.arc(e.x - e.r * 0.35, eyeY, flash ? 3.5 : 2.6, 0, Math.PI * 2); ctx2d.fill();
  ctx2d.beginPath(); ctx2d.arc(e.x + e.r * 0.35, eyeY, flash ? 3.5 : 2.6, 0, Math.PI * 2); ctx2d.fill();
  if (e.burnT > 0) {
    ctx2d.fillStyle = 'rgba(255,140,36,0.8)';
    ctx2d.beginPath(); ctx2d.arc(e.x, e.y - e.r, 3, 0, Math.PI * 2); ctx2d.fill();
  }
  if (e.hp < e.maxHp) {
    ctx2d.fillStyle = 'rgba(10,13,24,0.85)';
    ctx2d.fillRect(e.x - e.r, e.y - e.r - 10, e.r * 2, 4);
    ctx2d.fillStyle = '#FF4B6E';
    ctx2d.fillRect(e.x - e.r, e.y - e.r - 10, e.r * 2 * (e.hp / e.maxHp), 4);
  }
}
function drawPlayer(p, pal) {
  shadow(p.x, p.y + 12, 12, 4);
  const p2 = S.player;
  const swinging = p.swingT > 0;
  // scarf trailing opposite velocity
  const vx = p2.vx || 0, vy = p2.vy || 0;
  ctx2d.strokeStyle = '#F7C654';
  ctx2d.lineWidth = 3;
  ctx2d.beginPath();
  ctx2d.moveTo(p.x, p.y - 8);
  ctx2d.quadraticCurveTo(p.x - vx * 0.06, p.y - 4 + Math.sin(S.time * 6) * 2, p.x - vx * 0.12, p.y + 2 + Math.sin(S.time * 6 + 1) * 2);
  ctx2d.stroke();
  // cloak (trapezoid)
  ctx2d.fillStyle = p.iframes > 0 && Math.floor(S.time * 16) % 2 === 0 ? '#FF3B5C' : '#D96B27';
  ctx2d.beginPath();
  ctx2d.moveTo(p.x - 7, p.y - 12); ctx2d.lineTo(p.x + 7, p.y - 12);
  ctx2d.lineTo(p.x + 10, p.y + 12); ctx2d.lineTo(p.x - 10, p.y + 12);
  ctx2d.closePath(); ctx2d.fill();
  ctx2d.strokeStyle = '#FFE29A'; ctx2d.lineWidth = 1.2; ctx2d.stroke();
  // hood
  ctx2d.fillStyle = '#2A2226';
  ctx2d.beginPath(); ctx2d.arc(p.x, p.y - 14, 7, 0, Math.PI * 2); ctx2d.fill();
  ctx2d.fillStyle = '#F7C654';
  ctx2d.beginPath(); ctx2d.arc(p.x + Math.cos(p.face) * 2, p.y - 14 + Math.sin(p.face) * 2, 2.5, 0, Math.PI * 2); ctx2d.fill();
  // held tool/weapon rotated toward cursor
  const toolLen = S.hotbar === 2 ? 26 : 24;
  const ang = p.face + (swinging ? Math.sin((0.14 - p.swingT) / 0.14 * Math.PI) * 1.2 : 0);
  ctx2d.save();
  ctx2d.translate(p.x, p.y - 2);
  ctx2d.rotate(ang);
  ctx2d.strokeStyle = S.hotbar === 2 ? '#8a5a2b' : '#C4D7E8';
  ctx2d.lineWidth = 3;
  ctx2d.beginPath(); ctx2d.moveTo(0, 0); ctx2d.lineTo(toolLen, 0); ctx2d.stroke();
  if (S.player.melee === 'torchspear' && S.hotbar !== 2) {
    ctx2d.fillStyle = '#FF9429';
    ctx2d.beginPath(); ctx2d.arc(toolLen, 0, 4, 0, Math.PI * 2); ctx2d.fill();
  }
  ctx2d.restore();
  // stamina arc under feet when low
  if (p.stamina < 95) {
    ctx2d.strokeStyle = 'rgba(244,226,133,0.8)';
    ctx2d.lineWidth = 2;
    ctx2d.beginPath(); ctx2d.arc(p.x, p.y + 12, 14, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p.stamina / 100); ctx2d.stroke();
  }
}
function drawLighting(pal, W, H) {
  // offscreen darkness mask at 0.5x
  const lw = Math.ceil(W / 2), lh = Math.ceil(H / 2);
  lightCanvas.width = lw; lightCanvas.height = lh;
  lightCtx.setTransform(1, 0, 0, 1, 0, 0);
  lightCtx.clearRect(0, 0, lw, lh);
  lightCtx.fillStyle = `rgba(${pal.darkC[0]},${pal.darkC[1]},${pal.darkC[2]},${pal.dark})`;
  lightCtx.fillRect(0, 0, lw, lh);
  lightCtx.globalCompositeOperation = 'destination-out';
  const hole = (wx, wy, r) => {
    const sx = (wx - camX) / 2, sy = (wy - camY) / 2;
    if (sx < -r || sx > lw + r || sy < -r || sy > lh + r) return;
    const g = lightCtx.createRadialGradient(sx, sy, 0, sx, sy, r / 2);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(0.7, 'rgba(0,0,0,0.85)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    lightCtx.fillStyle = g;
    lightCtx.beginPath(); lightCtx.arc(sx, sy, r / 2, 0, Math.PI * 2); lightCtx.fill();
  };
  const flick = 1 + Math.sin(S.time * 11) * 0.03;
  if (S.hearth.fuel > 0) hole(CX, CY, hearthLightRadius() * flick);
  else hole(CX, CY, 45);
  for (const s of S.structures) {
    if (s.kind === 'pylon' && s.hp > 0) hole(s.x, s.y, PYLON_LIGHT);
    if (s.kind === 'brazier' && s.hp > 0) hole(s.x, s.y - 14, 70);
  }
  for (const l of firelinesCache) {
    const steps = Math.max(2, Math.floor(dist(l.ax, l.ay, l.bx, l.by) / 40));
    for (let i = 0; i <= steps; i++) hole(lerp(l.ax, l.bx, i / steps), lerp(l.ay, l.by, i / steps), 46);
  }
  if (S.player.melee === 'torchspear') hole(S.player.x, S.player.y, 85);
  lightCtx.globalCompositeOperation = 'source-over';
  ctx2d.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  ctx2d.drawImage(lightCanvas, 0, 0, W, H);
  // warm bloom over flames
  ctx2d.globalCompositeOperation = 'lighter';
  const bloom = (wx, wy, r, a) => {
    const sx = wx - camX, sy = wy - camY;
    const g = ctx2d.createRadialGradient(sx, sy, 0, sx, sy, r);
    g.addColorStop(0, `rgba(255,138,36,${a})`);
    g.addColorStop(1, 'rgba(255,138,36,0)');
    ctx2d.fillStyle = g;
    ctx2d.beginPath(); ctx2d.arc(sx, sy, r, 0, Math.PI * 2); ctx2d.fill();
  };
  if (S.hearth.fuel > 0) bloom(CX, CY, hearthLightRadius() * 0.7, 0.16);
  for (const s of S.structures) if (s.kind === 'pylon' && s.hp > 0) bloom(s.x, s.y - 24, 40, 0.12);
  ctx2d.globalCompositeOperation = 'source-over';
}
function drawWorldUI(dt) {
  // particles
  for (const pt of S.particles) {
    ctx2d.globalAlpha = clamp(pt.life / pt.max, 0, 1);
    ctx2d.fillStyle = pt.color;
    ctx2d.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size);
  }
  ctx2d.globalAlpha = 1;
  // floating texts
  ctx2d.font = '800 14px system-ui, sans-serif';
  ctx2d.textAlign = 'center';
  for (const f of S.floats) {
    ctx2d.globalAlpha = clamp(f.life / 0.9, 0, 1);
    ctx2d.fillStyle = f.color;
    ctx2d.fillText(f.text, f.x, f.y);
  }
  ctx2d.globalAlpha = 1;
  // off-screen threat chevrons
  const W = canvas.width / devicePixelRatio, H = canvas.height / devicePixelRatio;
  for (const e of S.enemies) {
    const sx = e.x - camX, sy = e.y - camY;
    if (sx > -20 && sx < W + 20 && sy > -20 && sy < H + 20) continue;
    const cxp = clamp(sx, 32, W - 32), cyp = clamp(sy, 32, H - 32);
    const a = Math.atan2(sy - cyp, sx - cxp);
    ctx2d.save();
    ctx2d.translate(cxp, cyp);
    ctx2d.rotate(a);
    ctx2d.fillStyle = e.type === 'howler' ? '#4EF2FF' : '#FF3B66';
    ctx2d.beginPath(); ctx2d.moveTo(10, 0); ctx2d.lineTo(-6, -7); ctx2d.lineTo(-6, 7); ctx2d.closePath(); ctx2d.fill();
    ctx2d.restore();
  }
  // boss bar
  if (S.bossRef && !S.bossRef.dead) {
    const W2 = canvas.width / devicePixelRatio;
    ctx2d.fillStyle = 'rgba(10,13,24,0.85)';
    ctx2d.fillRect(W2 / 2 - 150, 76, 300, 12);
    ctx2d.fillStyle = '#FF3B66';
    ctx2d.fillRect(W2 / 2 - 150, 76, 300 * (S.bossRef.hp / S.bossRef.maxHp), 12);
    ctx2d.fillStyle = '#fff';
    ctx2d.font = '700 11px system-ui, sans-serif';
    ctx2d.textAlign = 'center';
    ctx2d.fillText('HOLLOW WARDEN', W2 / 2, 70);
  }
  // blizzard streaks
  if (S.blizzardT > 0) {
    ctx2d.strokeStyle = 'rgba(220,235,255,0.35)';
    ctx2d.lineWidth = 1;
    for (let i = 0; i < 40; i++) {
      const x = camX + ((i * 137 + S.time * 400) % (W + 100)) - 50;
      const y = camY + (i * 89 % (H + 40));
      ctx2d.beginPath(); ctx2d.moveTo(x, y); ctx2d.lineTo(x - 18, y + 10); ctx2d.stroke();
    }
  }
}
function drawVignette(W, H) {
  if (S.player.warmth <= 0) {
    const g = ctx2d.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.32, W / 2, H / 2, Math.max(W, H) * 0.72);
    g.addColorStop(0, 'rgba(82,209,255,0)');
    g.addColorStop(1, 'rgba(82,209,255,0.4)');
    ctx2d.fillStyle = g;
    ctx2d.fillRect(0, 0, W, H);
  }
}

/* ---------------- HUD ---------------- */
const hudCache = {};
function setText(id, v) { if (hudCache[id] !== v) { hudCache[id] = v; const el = document.getElementById(id); if (el) el.textContent = v; } }
function setWidth(id, pct) { const k = id + ':w'; if (hudCache[k] !== pct) { hudCache[k] = pct; const el = document.getElementById(id); if (el) el.style.width = pct + '%'; } }
function fmtClock(sec) {
  sec = Math.max(0, Math.ceil(sec));
  return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
}
function updateHUD() {
  const p = S.player;
  setWidth('bar-hp', p.hp); setText('num-hp', Math.round(p.hp) + '/100');
  setWidth('bar-warm', p.warmth); setText('num-warm', Math.round(p.warmth) + '/100');
  setWidth('bar-hung', p.hunger); setText('num-hung', Math.round(p.hunger) + '/100');
  setWidth('bar-stam', p.stamina);
  const len = dayLength(S.day);
  const remain = len - S.dayT;
  setText('day-label', 'DAY ' + S.day + ' \u00B7 ' + S.phase.toUpperCase());
  setText('day-clock', fmtClock(remain));
  const frac = clamp(S.dayT / len, 0, 1);
  const pip = document.getElementById('cel-pip');
  if (pip) pip.style.left = (frac * 100) + '%';
  setWidth('bar-fuel', S.hearth.fuel / S.hearth.maxFuel * 100);
  setText('num-fuel', 'FUEL ' + Math.round(S.hearth.fuel / S.hearth.maxFuel * 100) + '%');
  setText('num-lines', 'FIRELINES: ' + firelinesCache.length);
  setText('num-score', liveScore().toLocaleString('en-US'));
  setText('r-wood', S.inv.wood); setText('r-stone', S.inv.stone); setText('r-iron', S.inv.iron);
  setText('r-berry', S.inv.berries); setText('r-shard', S.inv.shards);
  setText('r-food', S.food.skewers + S.food.stews + S.inv.berries);
  const novaBtn = document.getElementById('nova-cd');
  if (novaBtn) novaBtn.textContent = p.novaCd > 0 ? ' ' + Math.ceil(p.novaCd) + 's' : '';
  const bannerEl = document.getElementById('banner');
  if (S.bannerT > 0) { bannerEl.classList.remove('hidden'); bannerEl.textContent = S.bannerText; }
  else bannerEl.classList.add('hidden');
  const toastEl = document.getElementById('toast');
  if (S.toastT > 0) toastEl.textContent = S.toastText; else toastEl.textContent = '';
  // craft dot: any affordable unowned recipe
  const dot = document.getElementById('craft-dot');
  if (dot) {
    let any = false;
    for (const r of RECIPES) if (!ownedGear(r.id) && canAfford(r.cost) && !r.structure) { any = true; break; }
    dot.classList.toggle('hidden', !any);
  }
  drawMinimap();
}
function drawMinimap() {
  if (!mmCtx) return;
  const R = 58;
  mmCtx.clearRect(0, 0, 116, 116);
  mmCtx.fillStyle = 'rgba(15,20,36,0.9)';
  mmCtx.beginPath(); mmCtx.arc(R, R, R, 0, Math.PI * 2); mmCtx.fill();
  const sx = x => R + (x - CX) / ARENA_R * (R - 4);
  const sy = y => R + (y - CY) / ARENA_R * (R - 4);
  // firelines
  mmCtx.strokeStyle = 'rgba(255,140,36,0.8)';
  mmCtx.lineWidth = 1;
  for (const l of firelinesCache) { mmCtx.beginPath(); mmCtx.moveTo(sx(l.ax), sy(l.ay)); mmCtx.lineTo(sx(l.bx), sy(l.by)); mmCtx.stroke(); }
  // iron veins
  mmCtx.fillStyle = '#7BE0F5';
  for (const n of S.nodes) if (n.alive && n.type === 'iron') { mmCtx.fillRect(sx(n.x) - 1, sy(n.y) - 1, 2, 2); }
  // pylons
  mmCtx.fillStyle = '#FF9429';
  for (const s of S.structures) if (s.kind === 'pylon') { mmCtx.beginPath(); mmCtx.arc(sx(s.x), sy(s.y), 2.5, 0, Math.PI * 2); mmCtx.fill(); }
  // hearth star
  mmCtx.fillStyle = '#FFD56B';
  mmCtx.beginPath(); mmCtx.arc(sx(CX), sy(CY), 3.5, 0, Math.PI * 2); mmCtx.fill();
  // threats
  mmCtx.fillStyle = '#FF3B66';
  for (const e of S.enemies) { mmCtx.beginPath(); mmCtx.arc(sx(e.x), sy(e.y), 2, 0, Math.PI * 2); mmCtx.fill(); }
  // player
  mmCtx.fillStyle = '#fff';
  mmCtx.beginPath(); mmCtx.arc(sx(S.player.x), sy(S.player.y), 2.5, 0, Math.PI * 2); mmCtx.fill();
}

/* ---------------- hotbar & drawer ---------------- */
const SLOTS = [
  { key: '1', name: 'TOOL', icon: '\uD83E\uDE93' },
  { key: '2', name: 'MELEE', icon: '\u2694\uFE0F' },
  { key: '3', name: 'BOW', icon: '\uD83C\uDFF9' },
  { key: '4', name: 'PYLON', icon: '\uD83D\uDD2E' },
  { key: '5', name: 'BARRICADE', icon: '\uD83D\uDEE1\uFE0F' },
  { key: '6', name: 'BRAZIER', icon: '\uD83C\uDF87' },
];
function renderHotbar() {
  const hb = document.getElementById('hotbar');
  if (!hb) return;
  hb.innerHTML = '';
  SLOTS.forEach((s, i) => {
    const d = document.createElement('div');
    d.className = 'slot' + (S.hotbar === i ? ' active' : '');
    if (i === 2 && !S.player.bow) d.classList.add('dim');
    let cnt = '';
    if (i === 3) { const c = recipeById('pylon').cost; cnt = canAfford(c) ? '\u221E' : '0'; }
    if (i === 4) cnt = canAfford(recipeById('barricade').cost) ? '\u221E' : '0';
    if (i === 5) cnt = canAfford(recipeById('brazier').cost) ? '\u221E' : '0';
    d.innerHTML = '<span class="key">' + s.key + '</span><span class="ico">' + s.icon + '</span><span class="nm">' + s.name + '</span>' + (cnt ? '<span class="cnt">' + cnt + '</span>' : '');
    d.addEventListener('click', () => selectSlot(i));
    hb.appendChild(d);
  });
}
function selectSlot(i) {
  S.hotbar = i;
  if (i === 3) S.blueprint = 'pylon';
  else if (i === 4) S.blueprint = 'barricade';
  else if (i === 5) S.blueprint = 'brazier';
  else S.blueprint = null;
  renderHotbar();
}
let drawerTab = 'gear';
function renderRecipes() {
  const list = document.getElementById('recipe-list');
  if (!list) return;
  list.innerHTML = '';
  for (const r of RECIPES) {
    if (r.tab !== drawerTab) continue;
    const owned = ownedGear(r.id);
    const afford = canAfford(r.cost);
    const card = document.createElement('div');
    card.className = 'recipe' + (owned ? ' owned' : '');
    const costHtml = Object.entries(r.cost).map(([k, v]) => {
      const have = S.inv[k] || 0;
      return '<span class="' + (have >= v ? 'ok' : 'no') + '">' + v + ' ' + k + '</span>';
    }).join(' \u00B7 ');
    card.innerHTML = '<div class="ric">' + r.icon + '</div><div class="rbody"><div class="rname">' + r.name + '</div><div class="rtag">' + r.tag + '</div><div class="rcost">' + costHtml + '</div><div class="rtag">' + r.desc + '</div></div><div class="rcraft">' + (owned ? 'OWNED' : r.structure ? 'PLACE' : 'CRAFT') + '</div>';
    card.addEventListener('click', () => craft(r.id));
    list.appendChild(card);
  }
}
function openDrawer() {
  document.getElementById('drawer').classList.remove('hidden');
  // default to the tab with affordable upgrades
  for (const t of ['gear', 'build', 'camp']) {
    if (RECIPES.some(r => r.tab === t && !ownedGear(r.id) && canAfford(r.cost))) { drawerTab = t; break; }
  }
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === drawerTab));
  renderRecipes();
}
function closeDrawer() { document.getElementById('drawer').classList.add('hidden'); }

/* ---------------- end screen ---------------- */
function showEnd(won, preset) {
  const scr = document.getElementById('endscreen');
  scr.classList.remove('hidden');
  scr.classList.toggle('victory', won);
  const score = preset && preset.score !== undefined ? preset.score : S.score;
  const rank = preset && preset.rank ? preset.rank : rankFor(score);
  document.getElementById('end-title').textContent = won ? 'DAWN RECLAIMED!' : 'THE HEARTH WENT COLD';
  document.getElementById('end-cause').textContent = preset && preset.cause ? preset.cause : (won ? (S.winKind === 'spire' ? 'The Dawn Spire ignited \u2014 the dark recoiled from the keep.' : 'You held the firelines through five nights. Day six dawns golden.') : S.overCause);
  document.getElementById('end-rank').textContent = rank;
  document.getElementById('end-score').textContent = score.toLocaleString('en-US');
  const isBest = !preset && S.isNewBest;
  document.getElementById('end-best').classList.toggle('hidden', !isBest);
  const rows = preset && preset.rows ? preset.rows : breakdown();
  const tb = document.getElementById('end-breakdown');
  tb.innerHTML = rows.map(([k, v]) => '<tr><td>' + k + '</td><td>' + v.toLocaleString('en-US') + '</td></tr>').join('');
  const mins = Math.floor(S.elapsed / 60), secs = Math.floor(S.elapsed % 60);
  const timeStr = preset && preset.time ? preset.time : String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0');
  const trees = preset && preset.trees !== undefined ? preset.trees : S.stats.trees;
  const pylons = preset && preset.pylons !== undefined ? preset.pylons : S.stats.pylons;
  document.getElementById('end-stats').textContent = 'Time ' + timeStr + ' \u00B7 Trees ' + trees + ' \u00B7 Pylons ' + pylons + ' \u00B7 Best ' + Math.max(S.high, score).toLocaleString('en-US');
  document.getElementById('btn-endless').classList.toggle('hidden', !won);
  document.getElementById('hud').classList.add('hidden');
}

/* ---------------- update ---------------- */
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
  // hearth embers ambient
  if (Math.random() < dt * 6 && S.hearth.fuel > 0) burst(CX + (Math.random() - 0.5) * 30, CY - 6, 1, '#FF9429', 40);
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

/* ---------------- flow control ---------------- */
function blurActive() { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); }
function startRun(seed) {
  blurActive();
  S = freshState(seed === undefined ? (Math.floor(Math.random() * 1e9)) : seed);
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
  S = freshState(1337); S.high = loadHigh();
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
    if (Math.random() < dt * 6 && S.hearth.fuel > 0) burst(CX + (Math.random() - 0.5) * 30, CY - 6, 1, '#FF9429', 40);
    for (const pt of S.particles) { pt.life -= dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += 160 * dt; }
    S.particles = S.particles.filter(pt => pt.life > 0);
  }
  render(dt);
  if (!window.__shotReady) window.__shotReady = true;
  requestAnimationFrame(frame);
}

/* ---------------- boot & wiring ---------------- */
function boot() {
  canvas = document.getElementById('game');
  ctx2d = canvas.getContext('2d');
  lightCanvas = document.createElement('canvas');
  lightCtx = lightCanvas.getContext('2d');
  minimap = document.getElementById('minimap');
  mmCtx = minimap.getContext('2d');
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
    mouse.x = e.clientX; mouse.y = e.clientY;
    mouse.wx = e.clientX + camX; mouse.wy = e.clientY + camY;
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
    drawerTab = b.dataset.tab;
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
  camX = S.player.x - window.innerWidth / 2;
  camY = S.player.y - window.innerHeight / 2;
  requestAnimationFrame(frame);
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
window.addEventListener('load', boot);
