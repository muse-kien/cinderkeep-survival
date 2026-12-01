// CINDERKEEP — make.fun entry program (Node 22, standard library only).
//
// What this program does: it hands the game in. It copies the playable static
// game (game/) and the real gameplay screenshots (screenshots/) from beside
// this file into the output directory, then writes output/dossier.json — the
// summary the judge reads — using the vendored make.fun library. The game
// itself is plain static files with no build step, served over HTTP for
// play and screenshot capture: run `node serve.ts` and open
// http://localhost:8080 (the ES modules are loaded over HTTP, so do not
// expect it to run from a file:// URL).
//
// v2 layout: the game is a set of small ES modules under game/ — core/
// (seeded PRNG, utils, palettes, state, procedural audio), world/ (seeded
// worldgen + Firelines), entities/ (the five shade types), systems/
// (crafting, combat, day/night cycle, particles, score), ui/ (HUD +
// canvas renderer) and main.js as the browser entry. Worldgen and the
// simulation streams run on the seeded mulberry32 PRNG and are
// reproducible for a given seed; live play advances on frame-time dt
// rather than a fixed tick, so a real-time run is not a frame-exact
// replay. test.mjs at the repo root covers the pure modules.
//
// Local run (outside the grader's container, MAKEFUN_OUTPUT_DIR stands in
// for /output):
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Serve the game locally with `node serve.ts`, then open http://localhost:8080.

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildDossier,
  DossierError,
  type DossierCaps,
} from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Caps mirror the scorer's own gates: at most 4 screenshots, each at most
// 256 KiB; game/ at most 993 files / 48 MiB; dossier text at most 160 KiB.
const dossierLimits: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), {
    recursive: true,
  });
}

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, dossierLimits));
  console.log('dossier written to', join(out, 'dossier.json'));
} catch (err) {
  if (err instanceof DossierError) {
    console.error(`main.ts: no dossier.json written: ${err.message}`);
    process.exitCode = 1;
  } else {
    throw err;
  }
}
