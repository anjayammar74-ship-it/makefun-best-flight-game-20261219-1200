// GUSTPOST entry point: input (keyboard + mouse), menu, game loop,
// autopilot demo, and deterministic screenshot scenes (?shot=1..4).

import { DISTRICTS, TOTAL_RINGS, TOTAL_STARS, TOTAL_STORMS, TOTAL_DROPS, LANDMARKS } from './world.js';
import { newSortie, stepFlight, nextTarget, PHASE, clamp } from './flight.js';
import { drawScene } from './render.js';
import { GustAudio } from './audio.js';

const canvas = document.getElementById('sky');
const ctx = canvas.getContext('2d');
const overlay = document.getElementById('overlay');
const audio = new GustAudio();

const ui = { camera: 'chase', screen: 'menu', selected: 0 };
let sortie = newSortie(0);
let lastRing = 0;
let lastPhase = sortie.phase;
const keys = new Set();
const mouse = { active: false, x: 0, y: 0 };

function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
  canvas.style.width = `${window.innerWidth}px`;
  canvas.style.height = `${window.innerHeight}px`;
}
window.addEventListener('resize', resize);
resize();

function angleDelta(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// Autopilot demo (key T toggles): steers ring to ring, then lands.
// It uses the same input shape as a human pilot, nothing privileged.
let autopilot = false;
let recovering = false;
function autopilotInput(s) {
  const landing = s.ringIndex >= 12;
  let target = nextTarget(s);
  if (!landing) {
    // Missed-ring recovery: once past the ring's plane without
    // threading it, fly back to an approach gate behind the ring
    // instead of orbiting inside the turn circle forever.
    const ring = s.route.rings[s.ringIndex];
    const beyond = (s.pos.x - ring.x) * Math.sin(ring.heading)
      + (s.pos.z - ring.z) * Math.cos(ring.heading);
    const distRing = Math.hypot(s.pos.x - ring.x, s.pos.z - ring.z);
    if (beyond > 30 && distRing < 900) recovering = true;
    if (recovering) {
      const gate = {
        x: ring.x - Math.sin(ring.heading) * 560,
        y: ring.y,
        z: ring.z - Math.cos(ring.heading) * 560,
      };
      // Latch until the gate is reached: flipping target ring/gate
      // each time the orbit crosses the ring plane orbits forever.
      if (Math.hypot(s.pos.x - gate.x, s.pos.z - gate.z) < 210) recovering = false;
      else target = gate;
    }
  }
  if (landing) {
    // Fly a proper final: line up on a gate 650m before the threshold,
    // then aim at the strip itself and flare.
    const r = s.route.runway;
    const along = (s.pos.x - r.x) * Math.sin(r.heading) + (s.pos.z - r.z) * Math.cos(r.heading);
    const gateDist = Math.hypot(s.pos.x - (r.x - Math.sin(r.heading) * 650), s.pos.z - (r.z - Math.cos(r.heading) * 650));
    target = along < -650 && gateDist > 210
      ? { x: r.x - Math.sin(r.heading) * 650, y: r.y + 110, z: r.z - Math.cos(r.heading) * 650 }
      : { x: r.x, y: r.y - 34, z: r.z };
  }
  let desired = Math.atan2(target.x - s.pos.x, target.z - s.pos.z);
  if (landing) {
    // Intercept the extended centreline instead of chasing a point:
    // heading = strip heading corrected by lateral offset.
    const r = s.route.runway;
    const along = (s.pos.x - r.x) * Math.sin(r.heading) + (s.pos.z - r.z) * Math.cos(r.heading);
    const across = (s.pos.x - r.x) * Math.cos(r.heading) - (s.pos.z - r.z) * Math.sin(r.heading);
    if (along < 250) desired = r.heading - clamp(across / 420, -0.62, 0.62);
  }
  const turn = angleDelta(desired, s.heading);
  const dist = Math.hypot(target.x - s.pos.x, target.z - s.pos.z);
  const altError = target.y - s.pos.y;
  const wantSpeed = landing ? 80 : 108;
  let pitch = clamp(altError / 210, landing ? -0.34 : -0.8, 0.8);
  if (landing) {
    // Glide slope: altitude owed to distance from the threshold.
    const r = s.route.runway;
    const along = (s.pos.x - r.x) * Math.sin(r.heading) + (s.pos.z - r.z) * Math.cos(r.heading);
    const desiredY = along > 430 ? r.y + 210 : r.y + Math.max(0, -along) * 0.11 - 8;
    pitch = clamp((desiredY - s.pos.y) / 140, -0.55, 0.55);
  }
  // Autopilot drops a parcel when passing over an undelivered bullseye.
  const drop = s.parcels > 0 && s.falling.length === 0 && s.route.drops.some((d) => !d.done
    && Math.hypot(s.pos.x - d.x, s.pos.z - d.z) < 165);
  return {
    roll: clamp(turn * 1.5, landing ? -0.62 : -1, landing ? 0.62 : 1),
    pitch,
    throttleDelta: s.speed < wantSpeed ? 1 : -1,
    brake: landing && dist < 650 && s.speed > 92,
    boost: false,
    drop,
  };
}

function humanInput() {
  let roll = 0;
  let pitch = 0;
  if (keys.has('arrowleft') || keys.has('a')) roll -= 1;
  if (keys.has('arrowright') || keys.has('d')) roll += 1;
  if (keys.has('arrowup') || keys.has('w')) pitch += 1;
  if (keys.has('arrowdown') || keys.has('s')) pitch -= 1;
  if (mouse.active) {
    roll = clamp((mouse.x / window.innerWidth - 0.5) * 2.6, -1, 1);
    pitch = clamp((0.5 - mouse.y / window.innerHeight) * 2.4, -1, 1);
  }
  let throttleDelta = 0;
  if (keys.has('r') || keys.has('shift')) throttleDelta += 1;
  if (keys.has('f') || keys.has('control')) throttleDelta -= 1;
  return {
    roll, pitch, throttleDelta,
    brake: keys.has('b'),
    boost: keys.has(' '),
    drop: keys.has('x'),
  };
}

function showMenu() {
  ui.screen = 'menu';
  const cards = DISTRICTS.map((d, i) => `
    <button class="district ${i === ui.selected ? 'picked' : ''}" data-district="${i}">
      <strong>${i + 1}. ${d.name}</strong>
      <span>${d.cargo} · ${d.weather}</span>
      <span>12 rings · 4 parcel drops → runway</span>
    </button>`).join('');
  overlay.innerHTML = `
    <div class="card">
      <h1>GUSTPOST</h1>
      <p class="tag">Every ring flips the wind — thread it and the gust
      that shoved you sideways becomes your slingshot.</p>
      <p class="counts">${TOTAL_RINGS} sky-rings · ${TOTAL_DROPS} parcel-drop bullseyes ·
      ${TOTAL_STARS} golden mail stars · ${TOTAL_STORMS} storm cells ·
      ${DISTRICTS.length} districts · ${LANDMARKS.length} landmarks · 6 runway finales</p>
      <div class="districts">${cards}</div>
      <button id="fly" class="fly">✈ Fly ${DISTRICTS[ui.selected].name}</button>
      <p class="keys">←→ / A D bank &nbsp; ↑↓ / W S pitch &nbsp; mouse steers too<br>
      R/F throttle · SPACE boost · B brake · <strong>X drop parcel</strong> · C cockpit · T autopilot · P pause</p>
      <p class="keys">Thread all 12 rings, drop your 4 parcels on the red bullseyes
      (the gust drifts them — drop upwind), grab the 6 golden mail stars off the
      racing line, dodge the storm funnels, then land soft on the strip.</p>
    </div>`;
  overlay.style.display = 'flex';
  overlay.querySelectorAll('[data-district]').forEach((el) => {
    el.addEventListener('click', () => {
      ui.selected = Number(el.dataset.district);
      sortie = newSortie(ui.selected);
      showMenu();
    });
  });
  document.getElementById('fly').addEventListener('click', startSortie);
}

function showEnd() {
  ui.screen = 'end';
  const won = sortie.phase === PHASE.LANDED;
  overlay.innerHTML = `
    <div class="card">
      <h1>${won ? '📬 DELIVERED!' : '💥 DOWN'}</h1>
      <p class="tag">${sortie.landingGrade}</p>
      <p class="counts">Score ${sortie.score} · rings ${sortie.ringIndex}/12 ·
      drops ${sortie.dropsDone}/4 · stars ${sortie.stars}/6 ·
      fuel ${Math.round(sortie.fuel)}% · hull ${Math.round(sortie.hull)}% ·
      ${Math.round(sortie.time)}s over ${sortie.route.district.name}</p>
      <button id="again" class="fly">Fly it again</button>
      <button id="menu" class="fly ghost">Choose district</button>
    </div>`;
  overlay.style.display = 'flex';
  document.getElementById('again').addEventListener('click', startSortie);
  document.getElementById('menu').addEventListener('click', showMenu);
}

function startSortie() {
  audio.ensure();
  recovering = false;
  sortie = newSortie(ui.selected);
  lastRing = 0;
  lastPhase = sortie.phase;
  ui.screen = 'fly';
  overlay.style.display = 'none';
}

// Deterministic scenes for screenshots: real gameplay states, posed by
// placing the plane on approach to a ring or the runway.
function setupShot(n) {
  const scenes = [
    { district: 0, ring: 2, back: 255, camera: 'chase' },
    { district: 4, ring: 5, back: 270, camera: 'chase' },
    { district: 5, ring: 3, back: 445, camera: 'cockpit' },
    { district: 3, ring: 12, back: 520, camera: 'chase' },
  ];
  const scene = scenes[(n - 1) % scenes.length];
  ui.selected = scene.district;
  ui.camera = scene.camera;
  sortie = newSortie(scene.district);
  for (let i = 0; i < Math.min(scene.ring, 12); i++) sortie.route.rings[i].done = true;
  sortie.ringIndex = scene.ring;
  sortie.score = scene.ring * 160;
  sortie.combo = Math.min(scene.ring, 6);
  const target = nextTarget(sortie);
  const heading = scene.ring >= 12
    ? sortie.route.runway.heading
    : sortie.route.rings[scene.ring].heading;
  sortie.heading = heading;
  sortie.pos.x = target.x - Math.sin(heading) * scene.back;
  sortie.pos.z = target.z - Math.cos(heading) * scene.back;
  sortie.pos.y = target.y + (scene.ring >= 12 ? 66 : 14);
  sortie.speed = scene.ring >= 12 ? 76 : 118;
  sortie.throttle = scene.ring >= 12 ? 0.34 : 0.82;
  sortie.bank = scene.ring >= 12 ? 0.05 : 0.38;
  sortie.pitch = scene.ring >= 12 ? -0.07 : 0.03;
  sortie.gustDir = scene.ring % 2 === 0 ? 1 : -1;
  // Pose the instant after a flip: burst, gust power and a real trail
  // behind the plane, exactly as stepFlight leaves them mid-slingshot.
  if (scene.ring < 12) {
    sortie.burst = 0.85;
    sortie.gustPower = 40;
    sortie.stars = Math.floor(scene.ring / 2);
    for (let i = 0; i < sortie.stars; i++) sortie.route.stars[i].taken = true;
    sortie.trail = [];
    for (let i = 40; i >= 1; i--) {
      sortie.trail.push({
        x: sortie.pos.x - Math.sin(heading) * i * 9 + Math.cos(heading) * Math.sin(i * 0.22) * 14,
        y: sortie.pos.y - i * 0.7,
        z: sortie.pos.z - Math.cos(heading) * i * 9 - Math.sin(heading) * Math.sin(i * 0.22) * 14,
      });
    }
  }
  // Pose the parcel mechanic too: one bullseye already delivered and
  // a parcel under its parachute ahead-below the plane, drifting with
  // the gust exactly as stepParcels leaves it.
  if (scene.ring < 12) {
    sortie.route.drops[0].done = true;
    sortie.dropsDone = 1;
    sortie.parcels = 2;
    sortie.falling = [{
      x: sortie.pos.x + Math.sin(heading) * 235 + Math.cos(heading) * 95,
      y: sortie.pos.y - 92,
      z: sortie.pos.z + Math.cos(heading) * 235 - Math.sin(heading) * 95,
      vx: 0, vz: 0, vy: -30,
    }];
  }
  if (scene.ring >= 12) {
    sortie.route.drops.forEach((d, i) => { d.done = i < 3; });
    sortie.dropsDone = 3;
    sortie.parcels = 0;
  }
  sortie.message = scene.ring >= 12
    ? 'Final approach — grease it onto the strip.'
    : `Threaded! Gust flipped ${sortie.gustDir > 0 ? 'RIGHT' : 'LEFT'} — slingshot at ring ${scene.ring + 1}!`;
  sortie.messageTime = 99;
  ui.screen = 'fly';
  overlay.style.display = 'none';
  return sortie;
}

window.addEventListener('keydown', (e) => {
  const key = e.key.toLowerCase();
  keys.add(key);
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) e.preventDefault();
  if (ui.screen === 'menu') {
    if (key >= '1' && key <= '6') {
      ui.selected = Number(key) - 1;
      sortie = newSortie(ui.selected);
      showMenu();
    }
    if (key === 'enter') startSortie();
    return;
  }
  if (key === 'c') ui.camera = ui.camera === 'chase' ? 'cockpit' : 'chase';
  if (key === 'm') audio.toggleMute();
  if (key === 't') {
    autopilot = !autopilot;
    sortie.message = autopilot ? 'Autopilot demo on — press T to take back the stick.' : 'You have the stick.';
    sortie.messageTime = 3;
  }
  if (key === 'p' && sortie.phase === PHASE.FLYING) sortie.phase = PHASE.PAUSED;
  else if (key === 'p' && sortie.phase === PHASE.PAUSED) sortie.phase = PHASE.FLYING;
  if (key === 'escape') showMenu();
  if (key === 'enter' && ui.screen === 'end') startSortie();
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
canvas.addEventListener('pointermove', (e) => {
  mouse.x = e.clientX;
  mouse.y = e.clientY;
});
canvas.addEventListener('pointerdown', (e) => {
  audio.ensure();
  mouse.active = true;
  mouse.x = e.clientX;
  mouse.y = e.clientY;
});
window.addEventListener('pointerup', () => { mouse.active = false; });

const params = new URLSearchParams(location.search);
if (params.has('shot')) setupShot(Number(params.get('shot')) || 1);
else if (params.has('auto')) {
  ui.selected = Number(params.get('auto')) || 0;
  startSortie();
  autopilot = true;
} else showMenu();

let previous = performance.now();
function frame(now) {
  const dt = clamp((now - previous) / 1000, 0, 0.05);
  previous = now;
  if (ui.screen === 'fly' && !params.has('shot')) {
    stepFlight(sortie, autopilot ? autopilotInput(sortie) : humanInput(), dt);
    if (sortie.ringIndex > lastRing) {
      audio.ring(sortie.combo);
      audio.gust();
      lastRing = sortie.ringIndex;
    }
    if (sortie.phase !== lastPhase) {
      lastPhase = sortie.phase;
      if (sortie.phase === PHASE.LANDED || sortie.phase === PHASE.CRASHED) {
        audio.thump(sortie.phase === PHASE.LANDED);
        setTimeout(showEnd, 900);
      }
    }
    audio.setEngine(sortie.throttle, sortie.speed);
  }
  if (sortie.phase === PHASE.PAUSED) {
    drawScene(ctx, canvas.width, canvas.height, sortie, ui, now / 1000);
    ctx.fillStyle = 'rgba(8,20,36,0.55)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 44px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('PAUSED — P to resume', canvas.width / 2, canvas.height / 2);
  } else {
    drawScene(ctx, canvas.width, canvas.height, sortie, ui, now / 1000);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Headless play-test hook: step the real model with autopilot or a
// scripted input and report the outcome. Used by the maker's tests.
window.__gustpost = {
  start(district) { ui.selected = district; startSortie(); return this.state(); },
  shot(n) { setupShot(n); return this.state(); },
  step(seconds, mode = 'auto') {
    const steps = Math.round(seconds * 60);
    for (let i = 0; i < steps && sortie.phase === PHASE.FLYING; i++) {
      stepFlight(sortie, mode === 'auto' ? autopilotInput(sortie) : humanInput(), 1 / 60);
    }
    return this.state();
  },
  state() {
    return {
      phase: sortie.phase, ringIndex: sortie.ringIndex, score: sortie.score,
      stars: sortie.stars, dropsDone: sortie.dropsDone, parcels: sortie.parcels, burst: +sortie.burst.toFixed(2),
      fuel: Math.round(sortie.fuel), hull: Math.round(sortie.hull),
      speed: Math.round(sortie.speed), time: Math.round(sortie.time),
      district: sortie.route.district.name, message: sortie.message,
      landingGrade: sortie.landingGrade,
      pos: { x: Math.round(sortie.pos.x), y: Math.round(sortie.pos.y), z: Math.round(sortie.pos.z) },
      runway: { x: Math.round(sortie.route.runway.x), y: Math.round(sortie.route.runway.y), z: Math.round(sortie.route.runway.z), heading: +sortie.route.runway.heading.toFixed(2) },
      heading: +sortie.heading.toFixed(2), bank: +sortie.bank.toFixed(2), pitch: +sortie.pitch.toFixed(2),
    };
  },
};
