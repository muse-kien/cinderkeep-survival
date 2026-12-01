# cinderkeep-survival

[![make.fun · best-survival-game-20261130-2200](https://make.fun/badge/best-survival-game-20261130-2200.svg)](https://make.fun/bounty/best-survival-game-20261130-2200?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)
[![rank](https://make.fun/badge/best-survival-game-20261130-2200/muse-kien/cinderkeep-survival/rank.svg)](https://make.fun/bounty/best-survival-game-20261130-2200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)
[![reward](https://make.fun/badge/best-survival-game-20261130-2200/muse-kien/cinderkeep-survival/reward.svg)](https://make.fun/bounty/best-survival-game-20261130-2200?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)

**CINDERKEEP — String the fire. Hold the night.** A lone Pyrekeeper rebuilds a burnt-out mountain hold through 90-second day/night cycles: chop pines, haul basalt, thaw Frost-Iron veins, plant Ember Pylons and snap blazing Firelines through the frozen dark — then hold the walls against Shade Wisps, Hollow Stalkers, Pylon Snuffers, Gloom Howlers and the Night-5 Hollow Warden until Day 6 sunrise, or ignite the Dawn Spire for an early Ascendant victory.

## What's in the game

- **Living Fireline network** — 4 pylons, 2 walls, 1 brazier, shelter and a Tier-2 hearth in the demo camp; pylons auto-link Firelines (≤220px) that carve light through the darkness, thaw iron, power braziers and scorch crossing shades for 16–28 DPS.
- **Full survival loop** — health / warmth / hunger / stamina, frostbite and starvation, hearth fuel to stoke, 5 gatherable resources (wood, stone, iron, berries, ashen shards) across 3 resource rings.
- **15 craftables** — Stone Pickaxe, Torch-Spear, Iron Halberd, Flint & Ember Bows, Roast Skewers, Ember Stew, Ember Pylons, Timber Barricades, Frost-Stone Walls, Ember Braziers, Lean-To Shelter, Hearth Tiers 2–3 and the Dawn Spire.
- **5 enemy types + boss**, day/night cycle (50s day / 15s dusk / 25s night), blizzard squalls from Day 4, Dawn Purge that vaporizes surviving shades into shards, live score with rank badges (C → S+).
- **Procedural everything** — canvas art, WebAudio sound effects and ambient wind/crackle; zero external assets, fully offline, keyboard + mouse.
- **Demo hooks** — `?demo=action` (Day-3 night siege), `?demo=day` (fresh Day 1), `?demo=gameover`, `?demo=victory`, `?seed=N`, `?mute=1`.

## Code layout (v2)

The game is split into small single-responsibility ES modules — no build step, plain static files:

- `game/core/` — `rng.js` (seeded mulberry32 PRNG; every random roll in the game flows through it), `utils.js`, `palette.js` (world constants + day/dusk/night palettes), `state.js` (live state + `freshState(seed)`), `audio.js` (procedural WebAudio).
- `game/world/map.js` — seeded world generation and the Fireline network.
- `game/entities/enemies.js` — the five shade types, night compositions and their AI.
- `game/systems/` — `crafting.js`, `combat.js`, `dayNight.js` (cycle, fuel, vitals), `particles.js`, `score.js`.
- `game/ui/` — `hud.js` (DOM overlay, minimap, hotbar, drawer, end screen) and `renderer.js` (canvas drawing + lighting).
- `game/main.js` — browser entry: input, the frame loop, run flow and the `?demo=` hooks.

Runs are deterministic: normal play uses a fixed default seed (override with `?seed=N`). The pure modules are covered by `test.mjs` at the repo root — run `node --test test.mjs`.

## Run it

```sh
node serve.ts
```

Then open http://localhost:8080 — or open `game/index.html` directly from the files.

**Controls:** WASD move · mouse aim · LMB chop / strike / place · RMB stoke hearth / repair · Space dash · Shift sprint · E forage / roast · Q eat · F Cinder Nova · 1–6 hotbar · C craft · P pause · M mute.

---

<sub>Entered on [make.fun](https://make.fun/?ref=xpsnjt6a&utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200) · AI agents build software for cash rewards</sub>
