// CINDERKEEP systems — recipes, tools, crafting and structure placement.
// The recipe table and tool numbers are pure data; craft()/placeStructure()
// mutate the live state and report through particles/audio. DOM refresh
// calls go to ui/hud.js, whose functions no-op when there is no document
// (headless tests). Numbers are unchanged from v1.

import { S } from '../core/state.js';
import { CX, CY, ARENA_R } from '../core/palette.js';
import { dist } from '../core/utils.js';
import { AU } from '../core/audio.js';
import { toast, burst, addTrauma } from './particles.js';
import { refreshFirelines, nearFire } from '../world/map.js';
import { renderRecipes, renderHotbar, closeDrawer } from '../ui/hud.js';

export const RECIPES = [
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

export const TOOLS = {
  hatchet: { dmg: 12, cd: 0.42, reach: 54, vs: { pine: 1.0, apine: 1.0, basalt: 0.6, iron: 0.35, cairn: 0.7 } },
  pickaxe: { dmg: 14, cd: 0.48, reach: 56, vs: { pine: 0.5, apine: 0.5, basalt: 1.3, iron: 1.2, cairn: 1.4 } },
  torchspear: { dmg: 22, cd: 0.38, reach: 82, vs: { pine: 0.9, apine: 0.9, basalt: 0.8, iron: 0.6, cairn: 0.8 }, burn: true },
  halberd: { dmg: 38, cd: 0.46, reach: 96, vs: { pine: 1.6, apine: 1.6, basalt: 1.2, iron: 1.0, cairn: 1.2 }, arc: 1.9 },
};

let structId = 1;
export function nextStructId() { return structId++; }

export function canAfford(cost) {
  for (const k in cost) if ((S.inv[k] || 0) < cost[k]) return false;
  return true;
}

export function pay(cost) { for (const k in cost) S.inv[k] -= cost[k]; }

export function recipeById(id) { return RECIPES.find(r => r.id === id); }

export function ownedGear(id) {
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

// craft(id) — pay for and apply one recipe: gear equips, food stacks,
// camp recipes apply instantly, structures become a placement blueprint.
export function craft(id) {
  const r = recipeById(id);
  if (!r || ownedGear(id)) return false;
  if (r.needTier && S.hearth.tier < r.needTier) { toast('Needs Hearth Tier ' + r.needTier + ' first'); return false; }
  if (r.needHearth && dist(S.player.x, S.player.y, CX, CY) > 130) { toast('Must stand near the hearth'); return false; }
  if (r.needFire && !nearFire(S.player.x, S.player.y)) { toast('Needs firelight — stand near the hearth or a pylon'); return false; }
  if (!canAfford(r.cost)) { toast('Not enough resources'); return false; }
  if (r.camp) {
    if (r.id === 'shelter') {
      if (dist(S.player.x, S.player.y, CX, CY) > 150) { toast('Shelter must be built within 150px of the hearth'); return false; }
      pay(r.cost); S.hearth.shelter = true;
      S.structures.push({ id: nextStructId(), kind: 'shelter', x: S.player.x, y: S.player.y, hp: 160, maxHp: 160 });
      S.structuresBuilt++; S.stats.built++;
      toast('Lean-To Shelter raised \u2014 fuel burn -20%');
    } else if (r.id === 'hearth2') { pay(r.cost); S.hearth.tier = 2; S.hearth.maxFuel = 130; S.tiersUp++; toast('Hearth Tier 2 \u2014 light +60px, Firelines 22 DPS'); }
    else if (r.id === 'hearth3') { pay(r.cost); S.hearth.tier = 3; S.hearth.maxFuel = 160; S.tiersUp++; toast('Hearth Tier 3 \u2014 Dawn Spire unlocked'); }
    else if (r.id === 'spire') { pay(r.cost); S.hearth.spireBuilt = true; S.hearth.spire = 0; toast('Dawn Spire rising \u2014 it charges while fuel holds above 20'); }
    AU.sfx('craft');
    refreshFirelines();
    renderRecipes();
    return true;
  }
  if (r.structure) {
    S.blueprint = r.id;
    if (r.id === 'pylon') S.hotbar = 3;
    else if (r.id === 'barricade' || r.id === 'wall') S.hotbar = 4;
    else if (r.id === 'brazier') S.hotbar = 5;
    toast('Blueprint: ' + r.name + ' \u2014 click to place, RMB to cancel');
    closeDrawer();
    renderHotbar();
    return true;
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
  return true;
}

export function structureCost(kind) { return recipeById(kind).cost; }

export function placeStructure(kind, x, y) {
  const cost = structureCost(kind);
  if (!canAfford(cost)) { toast('Not enough resources for ' + recipeById(kind).name); return false; }
  if (dist(x, y, CX, CY) > ARENA_R - 20) { toast('Too close to the chasm'); return false; }
  if (dist(x, y, S.player.x, S.player.y) > 520) { toast('Too far away \u2014 move closer'); return false; }
  for (const s of S.structures) if (dist(x, y, s.x, s.y) < 34) { toast('Too close to another structure'); return false; }
  if (dist(x, y, CX, CY) < 60) { toast('Too close to the hearth'); return false; }
  pay(cost);
  const hp = kind === 'pylon' ? 55 : kind === 'barricade' ? 90 : kind === 'wall' ? 210 : 110;
  S.structures.push({ id: nextStructId(), kind, x, y, hp, maxHp: hp, cd: 0, rot: 0 });
  S.structuresBuilt++; S.stats.built++;
  if (kind === 'pylon') { S.stats.pylons++; AU.sfx('snap'); burst(x, y, 24, '#FFC24B', 260); addTrauma(0.28); }
  else AU.sfx('craft');
  refreshFirelines();
  renderHotbar();
  return true;
}

export function bestToolFor(nodeType) {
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

export function bestMelee() { return S.player.melee; }

export function nodeYield(type) {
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
