// CINDERKEEP core — world constants and the day / dusk / night palettes.
// Pure data only: no DOM, no state, safe to import anywhere.

import { hexRgb } from './utils.js';

export const WORLD = 2400, CX = 1200, CY = 1200, ARENA_R = 1120;
export const DAY_LEN = 90, DAY_DUSK_AT = 50, DAY_NIGHT_AT = 65; // day 50s / dusk 15s / night 25s
export const HEARTH = { x: CX, y: CY };
export const TETHER = 220;          // fireline link range
export const PYLON_LIGHT = 105;
export const WALLET_NOTE = 'CINDERKEEP v2 — built for make.fun best-survival-game-20261130-2200';

export const PALS = {
  day:  { ground: hexRgb('#243447'), accent: hexRgb('#334A62'), crack: hexRgb('#101722'), pine: [hexRgb('#1F5C58'), hexRgb('#3B877A')], trunk: hexRgb('#6B442A'), rock: [hexRgb('#4E5D70'), hexRgb('#7C8FA6')], iron: [hexRgb('#7BE0F5'), hexRgb('#C4D7E8')], berry: hexRgb('#FF4D79'), dark: 0.14, darkC: [10, 18, 32] },
  dusk: { ground: hexRgb('#232038'), accent: hexRgb('#392C4A'), crack: hexRgb('#0E0B1A'), pine: [hexRgb('#243A4D'), hexRgb('#4E4D6B')], trunk: hexRgb('#543124'), rock: [hexRgb('#4A435C'), hexRgb('#7D6982')], iron: [hexRgb('#69A9D1'), hexRgb('#B5A8C7')], berry: hexRgb('#F03E6B'), dark: 0.56, darkC: [42, 16, 46] },
  night:{ ground: hexRgb('#0F1424'), accent: hexRgb('#171F36'), crack: hexRgb('#06080F'), pine: [hexRgb('#122334'), hexRgb('#1D374D')], trunk: hexRgb('#3B211B'), rock: [hexRgb('#272E42'), hexRgb('#454F6B')], iron: [hexRgb('#3E75A8'), hexRgb('#7987A8')], berry: hexRgb('#CC2E5A'), dark: 0.89, darkC: [6, 9, 20] },
};

export const FIRE = { core: '#FFF4C2', glow: '#FF9429', ember: '#E84A1D', lineCore: '#FFE89E' };
