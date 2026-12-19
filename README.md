# GUSTPOST — every ring flips the wind

[![make.fun](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/c/best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/anjayammar74-ship-it/makefun-best-flight-game-20261219-1200/rank.svg)](https://make.fun/c/best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/anjayammar74-ship-it/makefun-best-flight-game-20261219-1200/reward.svg)](https://make.fun/c/best-flight-game-20261219-1200)

A mail-plane flight game for the [make.fun best flight game bounty](https://make.fun/c/best-flight-game-20261219-1200).
Thread a sky-ring and the gust that was shoving you sideways reverses —
the reversal itself is a slingshot that throws you at the next ring.
Plan your bank around the flip, or the wind plans it for you.

## Content

- **72 sky-rings** — 12 per route, shrinking as the route goes on
- **6 districts** — Saltwind Coast, River Delta, Pine Ridge, Desert Mesa,
  Lantern City and Snowfield, each with its own terrain, weather and cargo
- **12 landmarks** — lighthouse, suspension bridge, windmill row, balloon…
- **6 runway finales** — every route ends in a judged landing

## How to fly

Open `game/index.html` in a desktop browser (or serve `game/` statically).
No network, no build step.

- Arrow keys / WASD — bank and pitch; the mouse steers too
- R / F — throttle up / down; SPACE boost; B brake
- C — chase view / cockpit with lit gauges; T — autopilot demo
- P pause, M mute, 1–6 pick a district, ENTER fly

Thread all 12 rings, watch fuel, hull and the stall, then line up on the
strip and land soft. Centre-ring bonuses and combo multipliers reward
flying the gust instead of fighting it.

## Layout

- `game/` — the playable static game (`src/world.js` routes and districts,
  `src/flight.js` flight model, `src/render.js` terrain/rings/HUD,
  `src/audio.js` synth engine and chimes, `src/main.js` input and loop)
- `screenshots/` — real renders of the game
- `main.ts` — hand-in program: copies `game/` and `screenshots/` to
  `/output` and writes `dossier.json` via `vendor/makefun-game.ts`
- `LICENSE` — MIT
