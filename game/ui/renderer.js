// CINDERKEEP ui — the canvas renderer: camera, ground, Firelines, every
// entity painter, the darkness / lighting pass and world-space UI
// (particles, floats, threat chevrons, boss bar, blizzard). This is the
// only module besides hud.js that touches canvas; nothing here runs at
// import time.

import { S, mouse } from '../core/state.js';
import { CX, CY, WORLD, ARENA_R, TETHER, PYLON_LIGHT, FIRE } from '../core/palette.js';
import { clamp, lerp, dist, rgbStr } from '../core/utils.js';
import { fxRng } from '../core/rng.js';
import { firelinesCache, hearthLightRadius, isThawed } from '../world/map.js';
import { ENEMY_DEFS } from '../entities/enemies.js';
import { structureCost } from '../systems/crafting.js';
import { blendedPal } from '../systems/dayNight.js';

let canvas = null, ctx2d = null, lightCanvas = null, lightCtx = null, minimapEl = null, mmCtx = null;

export function initRenderer(gameCanvas, minimapCanvas) {
  canvas = gameCanvas;
  ctx2d = canvas.getContext('2d');
  lightCanvas = document.createElement('canvas');
  lightCtx = lightCanvas.getContext('2d');
  minimapEl = minimapCanvas;
  mmCtx = minimapEl ? minimapEl.getContext('2d') : null;
}

export function getCanvas() { return canvas; }
export function getMinimapCtx() { return mmCtx; }

let camX = CX, camY = CY;
export function getCam() { return { x: camX, y: camY }; }
export function setCam(x, y) { camX = x; camY = y; }

export function render(dt) {
  const W = canvas.width / devicePixelRatio, H = canvas.height / devicePixelRatio;
  const p = S.player;
  // camera follows player with trauma shake. The shake draws come from
  // the cosmetic fx stream: render() runs once per frame (even at zero
  // shake), so drawing from the gameplay stream here would make its
  // consumption depend on frame rate.
  camX = lerp(camX, clamp(p.x - W / 2, 0, WORLD - W), 0.12);
  camY = lerp(camY, clamp(p.y - H / 2, 0, WORLD - H), 0.12);
  if (W >= WORLD) camX = (WORLD - W) / 2;
  if (H >= WORLD) camY = (WORLD - H) / 2;
  const sh = S.trauma * S.trauma * 14;
  const shX = (fxRng() - 0.5) * sh, shY = (fxRng() - 0.5) * sh;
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
