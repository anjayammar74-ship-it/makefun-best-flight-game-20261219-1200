// Arcade flight model: throttle, bank-to-turn, pitch, stall, gust slingshot,
// fuel, hull, ring threading and a judged runway landing.

import { buildRoute, terrainHeight, RINGS_PER_ROUTE } from './world.js';

export const PHASE = { MENU: 'menu', FLYING: 'flying', LANDED: 'landed', CRASHED: 'crashed', PAUSED: 'paused' };

export function newSortie(districtIndex) {
  const route = buildRoute(districtIndex);
  return {
    phase: PHASE.FLYING,
    route,
    districtIndex,
    pos: { x: route.start.x, y: route.start.y, z: route.start.z },
    heading: route.start.heading,
    pitch: 0,
    bank: 0,
    speed: 92,
    throttle: 0.62,
    fuel: 100,
    hull: 100,
    score: 0,
    combo: 0,
    stars: 0,
    parcels: 4,
    dropsDone: 0,
    falling: [],
    landedParcels: [],
    dropCooldown: 0,
    burst: 0,
    ringIndex: 0,
    gustDir: 1,
    gustPower: 0,
    windSide: 14,
    time: 0,
    message: 'Thread ring 1 — the gust flips at every ring!',
    messageTime: 5,
    trail: [],
    landingGrade: '',
    shake: 0,
    stall: false,
    gearDown: true,
  };
}

export function headingDegrees(heading) {
  const deg = Math.round(((heading * 180 / Math.PI) % 360 + 360) % 360);
  return deg === 0 ? 360 : deg;
}

export function compassPoint(deg) {
  const points = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return points[Math.round(deg / 45) % 8];
}

function angleDelta(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// input: {pitch:-1..1, roll:-1..1, throttleDelta, brake, boost}
export function stepFlight(s, input, dt) {
  if (s.phase !== PHASE.FLYING) return s;
  s.time += dt;
  s.messageTime = Math.max(0, s.messageTime - dt);
  s.shake = Math.max(0, s.shake - dt * 2.4);
  s.burst = Math.max(0, s.burst - dt * 1.5);

  s.throttle = clamp(s.throttle + input.throttleDelta * dt * 0.55, 0, 1);
  const targetBank = input.roll * 0.92;
  s.bank += (targetBank - s.bank) * Math.min(1, dt * 4.2);
  const targetPitch = input.pitch * 0.46;
  s.pitch += (targetPitch - s.pitch) * Math.min(1, dt * 3.4);

  // Bank turns the aircraft; a steep bank bleeds speed unless you add power.
  const turnRate = Math.sin(s.bank) * 0.62 * clamp(s.speed / 95, 0.55, 1.25);
  s.heading += turnRate * dt;

  const thrust = s.throttle * 128;
  const drag = s.speed * 0.62 + Math.abs(s.bank) * 16 + (input.brake ? 55 : 0);
  const gravityAlongPath = -Math.sin(s.pitch) * 58;
  const boost = input.boost && s.fuel > 1 ? 34 : 0;
  s.speed = clamp(s.speed + (thrust - drag + gravityAlongPath + boost) * dt, 24, 212);

  s.stall = s.speed < 52 && s.pitch > 0.12;
  if (s.stall) {
    s.pitch -= dt * 0.55;
    s.shake = Math.max(s.shake, 0.35);
    if (s.messageTime <= 0) say(s, 'STALL — nose down, add throttle!');
  }

  // The standing gust shoves you sideways; each ring reverses it and the
  // reversal itself is the slingshot: a burst along your nose.
  s.gustPower = Math.max(0, s.gustPower - dt * 26);
  const settled = s.ringIndex >= RINGS_PER_ROUTE ? 0.35 : 1;
  const sideX = Math.cos(s.heading) * s.gustDir * (s.windSide * settled + s.gustPower * 0.35);
  const sideZ = -Math.sin(s.heading) * s.gustDir * (s.windSide * settled + s.gustPower * 0.35);

  const climb = Math.sin(s.pitch) * s.speed;
  s.pos.x += (Math.sin(s.heading) * Math.cos(s.pitch) * s.speed + sideX) * dt;
  s.pos.z += (Math.cos(s.heading) * Math.cos(s.pitch) * s.speed + sideZ) * dt;
  s.pos.y += climb * dt - (s.stall ? 26 * dt : 0);
  s.pos.y = Math.min(s.pos.y, 1500);

  s.fuel = Math.max(0, s.fuel - dt * (0.4 + s.throttle * 0.6 + (input.boost ? 1.1 : 0)));
  if (s.fuel <= 0) {
    s.throttle = 0;
    if (s.messageTime <= 0) say(s, 'Tank dry — glide to the runway!');
  }

  s.trail.push({ x: s.pos.x, y: s.pos.y, z: s.pos.z });
  if (s.trail.length > 90) s.trail.shift();

  checkRing(s);
  checkStarsAndStorms(s, dt);
  stepParcels(s, input, dt);
  checkGround(s, dt);
  return s;
}

function say(s, text) {
  s.message = text;
  s.messageTime = 3.2;
}

function checkRing(s) {
  const ring = s.route.rings[s.ringIndex];
  if (!ring) return;
  const dx = s.pos.x - ring.x;
  const dy = s.pos.y - ring.y;
  const dz = s.pos.z - ring.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < ring.radius) {
    ring.done = true;
    s.ringIndex += 1;
    s.combo += 1;
    const centred = dist < ring.radius * 0.42;
    const points = 100 + s.combo * 25 + (centred ? 75 : 0);
    s.score += points;
    // THE mechanic: the gust reverses and throws you forward.
    s.gustDir = ring.gust;
    s.gustPower = 46;
    s.burst = 1;
    s.speed = clamp(s.speed + 17, 0, 212);
    s.fuel = Math.min(100, s.fuel + 4);
    if (s.ringIndex >= RINGS_PER_ROUTE) {
      say(s, `All ${RINGS_PER_ROUTE} rings! Line up on the runway and land soft.`);
    } else {
      say(s, `${centred ? 'Dead centre!' : 'Threaded!'} +${points} — gust flipped ${s.gustDir > 0 ? 'RIGHT' : 'LEFT'}, slingshot!`);
    }
  } else if (dist < ring.radius * 1.7 && s.combo > 0 && Math.abs(dy) > ring.radius) {
    // Brushing past a ring without threading it breaks the combo.
    s.combo = 0;
  }
}

// Golden mail stars reward the rich line; storm cells punish clipping
// the dark columns beside later rings with a sideways shove and hull
// rattle. Both are real route content, placed by buildRoute.
function checkStarsAndStorms(s, dt) {
  for (const star of s.route.stars) {
    if (star.taken) continue;
    const dist = Math.hypot(s.pos.x - star.x, s.pos.y - star.y, s.pos.z - star.z);
    if (dist < star.radius) {
      star.taken = true;
      s.stars += 1;
      s.score += 150;
      s.fuel = Math.min(100, s.fuel + 6);
      s.burst = Math.max(s.burst, 0.7);
      say(s, `Golden mail star ${s.stars}/6! +150, fuel topped.`);
    }
  }
  for (const storm of s.route.storms) {
    const dist = Math.hypot(s.pos.x - storm.x, s.pos.z - storm.z);
    if (dist < storm.radius && s.pos.y < storm.top) {
      const away = Math.atan2(s.pos.x - storm.x, s.pos.z - storm.z);
      s.pos.x += Math.sin(away) * 72 * dt;
      s.pos.z += Math.cos(away) * 72 * dt;
      s.shake = Math.max(s.shake, 0.55);
      if (!storm.hit) {
        storm.hit = true;
        s.hull = Math.max(0, s.hull - 8);
        s.combo = 0;
        say(s, 'Storm cell! Shoved sideways, hull rattled, combo gone.');
      }
    }
  }
}

// Parcel drops: X releases a mail parcel under a parachute. It keeps
// the plane's forward speed, sinks at parachute rate and drifts with
// the standing gust — so a drop right after a ring flip drifts the
// other way. Land it inside a bullseye for +250 (bullseye +150 more).
function stepParcels(s, input, dt) {
  s.dropCooldown = Math.max(0, s.dropCooldown - dt);
  if (input.drop && s.parcels > 0 && s.dropCooldown <= 0) {
    s.parcels -= 1;
    s.dropCooldown = 1.4;
    s.falling.push({
      x: s.pos.x, y: s.pos.y - 8, z: s.pos.z,
      vx: Math.sin(s.heading) * s.speed * 0.34,
      vz: Math.cos(s.heading) * s.speed * 0.34,
      vy: -4,
    });
    say(s, `Parcel away! ${s.parcels} left — watch the gust drift it.`);
  }
  for (const p of s.falling) {
    p.vy = Math.max(p.vy - 70 * dt, -38);
    p.vx += Math.cos(s.heading) * s.gustDir * 9 * dt;
    p.vz += -Math.sin(s.heading) * s.gustDir * 9 * dt;
    p.vx *= (1 - dt * 1.15);
    p.vz *= (1 - dt * 1.15);
    p.x += p.vx * dt;
    p.z += p.vz * dt;
    p.y += p.vy * dt;
    const ground = terrainHeight(s.districtIndex, p.x, p.z);
    if (p.y <= ground + 3) {
      p.y = ground + 3;
      p.landed = true;
      s.landedParcels.push(p);
      let best = null;
      let bestDist = Infinity;
      for (const d of s.route.drops) {
        if (d.done) continue;
        const dist = Math.hypot(p.x - d.x, p.z - d.z);
        if (dist < bestDist) { bestDist = dist; best = d; }
      }
      if (best && bestDist <= best.radius) {
        best.done = true;
        s.dropsDone += 1;
        const bullseye = bestDist <= 42;
        const points = 250 + (bullseye ? 150 : 0);
        s.score += points;
        s.fuel = Math.min(100, s.fuel + 5);
        say(s, `${bullseye ? 'BULLSEYE' : 'Delivered'} at ${best.name}! +${points} (${s.dropsDone}/4 drops)`);
      } else {
        s.score += 25;
        say(s, 'Parcel down in the rough — +25, aim upwind of the bullseye.');
      }
    }
  }
  s.falling = s.falling.filter((p) => !p.landed);
}

function checkGround(s, dt) {
  const ground = terrainHeight(s.districtIndex, s.pos.x, s.pos.z);
  const runway = s.route.runway;
  const along = (s.pos.x - runway.x) * Math.sin(runway.heading)
    + (s.pos.z - runway.z) * Math.cos(runway.heading);
  const across = (s.pos.x - runway.x) * Math.cos(runway.heading)
    - (s.pos.z - runway.z) * Math.sin(runway.heading);
  const overRunway = Math.abs(along) < runway.length / 2 && Math.abs(across) < runway.width / 2;
  const deck = overRunway ? runway.y : ground;

  if (s.pos.y <= deck + 7) {
    const descent = Math.sin(s.pitch) * s.speed;
    const aligned = Math.abs(angleDelta(s.heading, runway.heading)) < 0.52;
    const gentle = descent > -30 && s.speed < 122 && Math.abs(s.bank) < 0.68;
    if (overRunway && s.ringIndex >= RINGS_PER_ROUTE && aligned && gentle) {
      s.phase = PHASE.LANDED;
      const softness = Math.max(0, 1 - Math.abs(descent) / 26);
      const bonus = Math.round(300 + softness * 300 + s.fuel * 2 + s.hull);
      s.score += bonus;
      s.landingGrade = softness > 0.72 ? 'Greased it — the mail never felt a thing.'
        : softness > 0.4 ? 'Firm arrival, sacks intact.' : 'Bounced in, but the post is home.';
      say(s, `Delivered! Landing bonus +${bonus}.`);
    } else if (overRunway && s.ringIndex < RINGS_PER_ROUTE && gentle && aligned) {
      // Touch-and-go before the route is done: bounce back into the air.
      s.pos.y = deck + 26;
      s.pitch = Math.max(s.pitch, 0.16);
      s.hull = Math.max(0, s.hull - 6);
      say(s, 'Touch-and-go! Finish the rings before the final landing.');
    } else {
      s.phase = PHASE.CRASHED;
      s.hull = 0;
      s.shake = 1;
      s.landingGrade = overRunway
        ? 'Too fast, too steep or off-line on the strip.'
        : 'The terrain won that argument.';
      say(s, 'Down. The sacks will walk the last mile.');
    }
  }
  void dt;
}

export function nextTarget(s) {
  if (s.ringIndex < RINGS_PER_ROUTE) {
    const ring = s.route.rings[s.ringIndex];
    return { x: ring.x, y: ring.y, z: ring.z, label: `RING ${s.ringIndex + 1}`, radius: ring.radius };
  }
  const r = s.route.runway;
  return { x: r.x, y: r.y + 30, z: r.z, label: 'RUNWAY', radius: 90 };
}

export function targetBearing(s) {
  const t = nextTarget(s);
  const world = Math.atan2(t.x - s.pos.x, t.z - s.pos.z);
  return {
    relative: angleDelta(world, s.heading),
    distance: Math.hypot(t.x - s.pos.x, t.y - s.pos.y, t.z - s.pos.z),
    label: t.label,
  };
}

export function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}
