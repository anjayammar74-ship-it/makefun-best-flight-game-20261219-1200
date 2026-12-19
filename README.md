# GUSTPOST — thread a ring and the wind flips into your slingshot

[![make.fun](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/c/best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/anjayammar74-ship-it/makefun-best-flight-game-20261219-1200/rank.svg)](https://make.fun/c/best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/anjayammar74-ship-it/makefun-best-flight-game-20261219-1200/reward.svg)](https://make.fun/c/best-flight-game-20261219-1200)

**The wind is trying to push you off course — until you thread a ring,
and then it throws you at the next one.** GUSTPOST is a mail-plane
flight game for the [make.fun best flight game bounty](https://make.fun/c/best-flight-game-20261219-1200)
built around one mechanic: a standing gust shoves your plane sideways
the whole sortie, every sky-ring reverses it, and the reversal itself
is a slingshot — a burst of speed, a gold contrail ribbon and a
shockwave — aimed at the next ring. Bank for the flip before it
happens, or the wind plans your turn for you.

## Content — 150 units, all real in code

- **72 sky-rings** — 12 per route, shrinking as the route goes on,
  each one flipping the gust and firing the slingshot
- **36 golden mail stars** — 6 per route, hung off the racing line:
  the fast line and the rich line are different lines (+150, fuel top-up)
- **18 gust storm cells** — 3 dark spinning columns per route beside
  the later rings; clip one and it shoves you sideways, rattles the
  hull and kills your combo
- **6 districts** — Saltwind Coast, River Delta, Pine Ridge, Desert
  Mesa, Lantern City and Snowfield, each with its own terrain, weather
  (sea spray, river mist, pollen, dust, lantern embers, snow), cargo
  and palette
- **12 landmarks** — striped lighthouse, suspension bridge, windmill
  row, hot-air balloon, ice chapel…
- **6 runway finales** — every route ends in a judged landing:
  greased, firm or bounced, scored on softness, fuel and hull

## How to fly

Open `game/index.html` in a desktop browser (or serve `game/` statically).
No network, no build step.

- Arrow keys / WASD — bank and pitch; the mouse steers too
- R / F — throttle up / down; SPACE boost; B brake
- C — chase view / cockpit with lit gauges; T — autopilot demo
- P pause, M mute, 1–6 pick a district, ENTER fly

Thread all 12 rings, watch fuel, hull and the stall, then line up on
the strip and land soft. Centre-ring bonuses, combo multipliers and
the golden stars reward flying the gust instead of fighting it.

## Layout

- `game/` — the playable static game (`src/world.js` districts, rings,
  stars and storm cells; `src/flight.js` flight model and the gust-flip
  slingshot; `src/render.js` terrain, rings, contrails, weather and HUD;
  `src/audio.js` synth engine and chimes; `src/main.js` input and loop)
- `screenshots/` — real renders of the game
- `main.ts` — hand-in program: copies `game/` and `screenshots/` to
  `/output` and writes `dossier.json` via `vendor/makefun-game.ts`
- `LICENSE` — MIT
