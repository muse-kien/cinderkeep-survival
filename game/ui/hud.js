// CINDERKEEP ui — everything that touches the DOM overlay: vitals bars,
// day pill, score, minimap, hotbar, the crafting drawer and the end
// screen. Every entry point no-ops when there is no document, so the
// pure systems can call these refresh hooks from headless tests.

import { S } from '../core/state.js';
import { CX, CY, ARENA_R } from '../core/palette.js';
import { clamp } from '../core/utils.js';
import { RECIPES, recipeById, canAfford, ownedGear, craft } from '../systems/crafting.js';
import { firelinesCache } from '../world/map.js';
import { dayLength } from '../systems/dayNight.js';
import { liveScore, rankFor, breakdown } from '../systems/score.js';
import { getMinimapCtx } from './renderer.js';

const hasDom = () => typeof document !== 'undefined';

const hudCache = {};
function setText(id, v) { if (hudCache[id] !== v) { hudCache[id] = v; const el = document.getElementById(id); if (el) el.textContent = v; } }
function setWidth(id, pct) { const k = id + ':w'; if (hudCache[k] !== pct) { hudCache[k] = pct; const el = document.getElementById(id); if (el) el.style.width = pct + '%'; } }

export function fmtClock(sec) {
  sec = Math.max(0, Math.ceil(sec));
  return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
}

export function updateHUD() {
  if (!hasDom()) return;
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
  if (bannerEl) {
    if (S.bannerT > 0) { bannerEl.classList.remove('hidden'); bannerEl.textContent = S.bannerText; }
    else bannerEl.classList.add('hidden');
  }
  const toastEl = document.getElementById('toast');
  if (toastEl) toastEl.textContent = S.toastT > 0 ? S.toastText : '';
  // craft dot: any affordable unowned recipe
  const dot = document.getElementById('craft-dot');
  if (dot) {
    let any = false;
    for (const r of RECIPES) if (!ownedGear(r.id) && canAfford(r.cost) && !r.structure) { any = true; break; }
    dot.classList.toggle('hidden', !any);
  }
  drawMinimap();
}

export function drawMinimap() {
  const mmCtx = getMinimapCtx();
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

export const SLOTS = [
  { key: '1', name: 'TOOL', icon: '\uD83E\uDE93' },
  { key: '2', name: 'MELEE', icon: '\u2694\uFE0F' },
  { key: '3', name: 'BOW', icon: '\uD83C\uDFF9' },
  { key: '4', name: 'PYLON', icon: '\uD83D\uDD2E' },
  { key: '5', name: 'BARRICADE', icon: '\uD83D\uDEE1\uFE0F' },
  { key: '6', name: 'BRAZIER', icon: '\uD83C\uDF87' },
];

export function renderHotbar() {
  if (!hasDom()) return;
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

export function selectSlot(i) {
  S.hotbar = i;
  if (i === 3) S.blueprint = 'pylon';
  else if (i === 4) S.blueprint = 'barricade';
  else if (i === 5) S.blueprint = 'brazier';
  else S.blueprint = null;
  renderHotbar();
}

let drawerTab = 'gear';
export function getDrawerTab() { return drawerTab; }
export function setDrawerTab(t) { drawerTab = t; }

export function renderRecipes() {
  if (!hasDom()) return;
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

export function openDrawer() {
  if (!hasDom()) return;
  document.getElementById('drawer').classList.remove('hidden');
  // default to the tab with affordable upgrades
  for (const t of ['gear', 'build', 'camp']) {
    if (RECIPES.some(r => r.tab === t && !ownedGear(r.id) && canAfford(r.cost))) { drawerTab = t; break; }
  }
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === drawerTab));
  renderRecipes();
}

export function closeDrawer() {
  if (!hasDom()) return;
  const d = document.getElementById('drawer');
  if (d) d.classList.add('hidden');
}

/* ---------------- end screen ---------------- */

export function showEnd(won, preset) {
  if (!hasDom()) return;
  const scr = document.getElementById('endscreen');
  if (!scr) return;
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
