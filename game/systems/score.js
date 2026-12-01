// CINDERKEEP systems — score, ranks, the end-of-run breakdown and the
// win / lose transitions. localStorage access is fully guarded so this
// module is safe headless; the end screen itself lives in ui/hud.js.

import { S } from '../core/state.js';
import { AU } from '../core/audio.js';
import { showEnd } from '../ui/hud.js';

export function liveScore() {
  let s = 250 * (S.day - 1) + Math.floor(S.dayT * 2);
  s += 25 * S.kills.wisp + 60 * S.kills.stalker + 85 * S.kills.snuffer + 95 * S.kills.howler + 600 * S.kills.warden;
  s += 75 * S.purgeCount;
  s += 40 * S.maxLines;
  s += 50 * S.structuresBuilt + 300 * S.tiersUp;
  if (S.won) s += S.winKind === 'spire' ? 2500 : 1500;
  return s;
}

export function rankFor(score) {
  if (score >= 7500) return 'S+';
  if (score >= 5000) return 'S';
  if (score >= 3000) return 'A';
  if (score >= 1500) return 'B';
  return 'C';
}

export function breakdown() {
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

export function gameOver(cause) {
  if (S.mode !== 'play') return;
  S.mode = 'over'; S.won = false; S.overCause = cause;
  S.score = liveScore();
  saveHigh();
  AU.sfx('die');
  showEnd(false);
}

export function victory(kind) {
  if (S.mode !== 'play') return;
  S.mode = 'win'; S.won = true; S.winKind = kind;
  S.score = liveScore();
  saveHigh();
  AU.sfx('chime');
  showEnd(true);
}

export function saveHigh() {
  try {
    const prev = parseInt(localStorage.getItem('cinderkeep_highscore') || '0', 10);
    S.high = Math.max(prev, S.score);
    localStorage.setItem('cinderkeep_highscore', String(S.high));
    S.isNewBest = S.score >= prev && S.score > 0;
  } catch (e) { S.high = S.score; S.isNewBest = false; }
}

export function loadHigh() {
  try { return parseInt(localStorage.getItem('cinderkeep_highscore') || '0', 10); } catch (e) { return 0; }
}
