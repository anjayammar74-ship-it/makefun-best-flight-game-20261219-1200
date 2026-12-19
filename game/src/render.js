// Canvas renderer: projected terrain districts, sky-rings, runway,
// landmarks, a big chase-view mail plane, lit cockpit gauges and HUD.

import { DISTRICTS, LANDMARKS, hashNoise, terrainHeight } from './world.js';
import { headingDegrees, compassPoint, targetBearing, clamp } from './flight.js';

const FOCAL = 780;

function projector(s, w, h) {
  const sinH = Math.sin(s.heading);
  const cosH = Math.cos(s.heading);
  const sinP = Math.sin(s.pitch * 0.72);
  const cosP = Math.cos(s.pitch * 0.72);
  const roll = -s.bank * 0.5;
  const cosR = Math.cos(roll);
  const sinR = Math.sin(roll);
  const cx = w / 2;
  const cy = h * 0.46;
  const camY = s.pos.y + 26;
  return (x, y, z) => {
    const dx = x - s.pos.x;
    const dz = z - s.pos.z;
    const dy = y - camY;
    const forward0 = dx * sinH + dz * cosH;
    const right0 = dx * cosH - dz * sinH;
    const up = dy * cosP - forward0 * sinP;
    const forward = dy * sinP + forward0 * cosP;
    if (forward < 12) return null;
    let sx = (right0 / forward) * FOCAL;
    let sy = -(up / forward) * FOCAL;
    const rx = sx * cosR - sy * sinR;
    const ry = sx * sinR + sy * cosR;
    return { x: cx + rx, y: cy + ry, f: forward, scale: FOCAL / forward };
  };
}

function poly(ctx, pts, fill) {
  if (pts.some((p) => !p)) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp((n >> 16) + amt, 0, 255);
  const g = clamp(((n >> 8) & 255) + amt, 0, 255);
  const b = clamp((n & 255) + amt, 0, 255);
  return `rgb(${r},${g},${b})`;
}

function drawSky(ctx, w, h, s, time) {
  const d = s.route.district;
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, d.sky[0]);
  grad.addColorStop(0.55, d.sky[1]);
  grad.addColorStop(1, d.fog);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  // Distant landmass band so the horizon never reads as empty sky.
  const horizon = h * (0.52 - s.pitch * 0.22);
  const land = ctx.createLinearGradient(0, horizon, 0, h);
  land.addColorStop(0, d.fog);
  land.addColorStop(0.35, d.ground[1]);
  land.addColorStop(1, d.ground[0]);
  ctx.fillStyle = land;
  ctx.beginPath();
  ctx.moveTo(0, horizon + 26);
  for (let x = 0; x <= w; x += 80) {
    ctx.lineTo(x, horizon + Math.sin(x * 0.004 + s.heading * 3) * 22 + Math.sin(x * 0.013) * 8);
  }
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.fill();
  // Sun with a warm halo, fixed to the heading so turns feel real.
  const sunAngle = ((0.9 - s.heading) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
  const sunX = w / 2 + sunAngle * w * 0.42;
  const sunY = h * 0.16;
  if (sunX > -120 && sunX < w + 120) {
    const halo = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 130);
    halo.addColorStop(0, 'rgba(255,244,190,0.95)');
    halo.addColorStop(0.25, 'rgba(255,220,130,0.55)');
    halo.addColorStop(1, 'rgba(255,220,130,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(sunX - 140, sunY - 140, 280, 280);
    ctx.beginPath();
    ctx.arc(sunX, sunY, 30, 0, Math.PI * 2);
    ctx.fillStyle = '#fff3c4';
    ctx.fill();
  }
  void time;
}

function drawTerrain(ctx, w, h, s, project) {
  const cell = 150;
  const range = 11;
  const baseX = Math.round(s.pos.x / cell) * cell;
  const baseZ = Math.round(s.pos.z / cell) * cell;
  const cells = [];
  for (let i = -range; i < range; i++) {
    for (let j = -range; j < range; j++) {
      const x = baseX + i * cell;
      const z = baseZ + j * cell;
      const dist = Math.hypot(x - s.pos.x, z - s.pos.z);
      cells.push({ x, z, dist });
    }
  }
  cells.sort((a, b) => b.dist - a.dist);
  for (const c of cells) {
    const di = s.districtIndex;
    const d = DISTRICTS[di];
    const corners = [[0, 0], [cell, 0], [cell, cell], [0, cell]].map(([ox, oz]) => {
      const x = c.x + ox;
      const z = c.z + oz;
      return project(x, terrainHeight(di, x, z), z);
    });
    if (corners.some((p) => !p)) continue;
    const midH = terrainHeight(di, c.x + cell / 2, c.z + cell / 2);
    const pick = Math.floor(hashNoise(c.x * 0.01, c.z * 0.01) * d.ground.length) % d.ground.length;
    let colour = d.ground[pick];
    if (d.id === 'coast' && midH < 3) colour = '#2e8fb0';
    if (d.id === 'delta' && hashNoise(c.z * 0.02, c.x * 0.005) > 0.82) colour = '#3e8fa8';
    const fogAmt = clamp((c.dist - 900) / 2400, 0, 0.72);
    poly(ctx, corners, shade(colour.startsWith('#') ? colour : '#888888', Math.round(midH * 0.16 - fogAmt * 34)));
    if (fogAmt > 0.25) {
      ctx.globalAlpha = fogAmt * 0.55;
      poly(ctx, corners, d.fog);
      ctx.globalAlpha = 1;
    }
  }
  void w; void h;
}

function drawScatter(ctx, s, project) {
  const cell = 150;
  const items = [];
  const baseX = Math.round(s.pos.x / cell) * cell;
  const baseZ = Math.round(s.pos.z / cell) * cell;
  for (let i = -9; i < 9; i++) {
    for (let j = -9; j < 9; j++) {
      const gx = baseX + i * cell;
      const gz = baseZ + j * cell;
      const r = hashNoise(gx * 0.013, gz * 0.017);
      if (r < 0.42) continue;
      const x = gx + r * cell;
      const z = gz + hashNoise(gz * 0.011, gx * 0.019) * cell;
      const di = s.districtIndex;
      const y = terrainHeight(di, x, z);
      const p = project(x, y, z);
      if (!p || p.f > 2600) continue;
      items.push({ p, di, r, x, z, y });
    }
  }
  items.sort((a, b) => b.p.f - a.p.f);
  for (const it of items) {
    const d = DISTRICTS[it.di];
    const hgt = (d.id === 'city' ? 90 + it.r * 150 : d.id === 'pine' || d.id === 'snow' ? 46 + it.r * 40 : 30 + it.r * 34) * it.p.scale;
    const wid = hgt * (d.id === 'city' ? 0.62 : 0.42);
    if (hgt < 3) continue;
    if (d.id === 'city') {
      ctx.fillStyle = shade('#5a6480', Math.round(it.r * 36 - 12));
      ctx.fillRect(it.p.x - wid / 2, it.p.y - hgt, wid, hgt);
      ctx.fillStyle = 'rgba(255,224,130,0.95)';
      const rows = Math.max(2, Math.floor(hgt / 14));
      for (let k = 0; k < rows; k++) {
        if (hashNoise(it.x, k * 3.1) > 0.45) {
          ctx.fillRect(it.p.x - wid * 0.3, it.p.y - hgt + 6 + k * 13, Math.max(2, wid * 0.16), 4);
          ctx.fillRect(it.p.x + wid * 0.12, it.p.y - hgt + 6 + k * 13, Math.max(2, wid * 0.16), 4);
        }
      }
    } else if (d.id === 'mesa') {
      ctx.fillStyle = '#a85f38';
      ctx.beginPath();
      ctx.moveTo(it.p.x - wid, it.p.y);
      ctx.lineTo(it.p.x - wid * 0.55, it.p.y - hgt);
      ctx.lineTo(it.p.x + wid * 0.55, it.p.y - hgt);
      ctx.lineTo(it.p.x + wid, it.p.y);
      ctx.closePath();
      ctx.fill();
    } else {
      // Pine / palm / snow fir: trunk plus layered canopy.
      ctx.fillStyle = '#6b4a2f';
      ctx.fillRect(it.p.x - 2, it.p.y - hgt * 0.3, 4, hgt * 0.3);
      ctx.fillStyle = d.id === 'snow' ? '#3f7d6b' : d.id === 'coast' ? '#2e9e6b' : '#256b45';
      for (let k = 0; k < 3; k++) {
        const yy = it.p.y - hgt * (0.28 + k * 0.24);
        const ww = wid * (1 - k * 0.26);
        ctx.beginPath();
        ctx.moveTo(it.p.x - ww, yy);
        ctx.lineTo(it.p.x, yy - hgt * 0.42);
        ctx.lineTo(it.p.x + ww, yy);
        ctx.closePath();
        ctx.fill();
      }
      if (d.id === 'snow') {
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        ctx.beginPath();
        ctx.arc(it.p.x, it.p.y - hgt * 1.02, Math.max(2, wid * 0.18), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}

function drawLandmarks(ctx, s, project) {
  const route = s.route;
  route.rings.forEach((ring, i) => {
    if (i % 6 !== 2) return;
    const x = ring.x + Math.cos(ring.heading) * 340;
    const z = ring.z - Math.sin(ring.heading) * 340;
    const y = terrainHeight(s.districtIndex, x, z);
    const p = project(x, y, z);
    if (!p || p.f > 3400) return;
    const hgt = 190 * p.scale;
    if (hgt < 8) return;
    const name = LANDMARKS[(s.districtIndex * 2 + i) % LANDMARKS.length];
    ctx.save();
    ctx.translate(p.x, p.y);
    if (name.includes('lighthouse') || name.includes('tower') || name.includes('chapel')) {
      ctx.fillStyle = '#f4f1e8';
      ctx.fillRect(-hgt * 0.13, -hgt, hgt * 0.26, hgt);
      ctx.fillStyle = '#e4572e';
      for (let k = 0; k < 3; k++) ctx.fillRect(-hgt * 0.13, -hgt + k * hgt * 0.3, hgt * 0.26, hgt * 0.14);
      ctx.fillStyle = '#ffd166';
      ctx.beginPath();
      ctx.arc(0, -hgt - hgt * 0.06, hgt * 0.1, 0, Math.PI * 2);
      ctx.fill();
    } else if (name.includes('balloon')) {
      ctx.fillStyle = '#ef476f';
      ctx.beginPath();
      ctx.ellipse(0, -hgt * 1.25, hgt * 0.34, hgt * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffd166';
      ctx.fillRect(-hgt * 0.1, -hgt * 1.62, hgt * 0.2, hgt * 0.75);
      ctx.fillStyle = '#7a5230';
      ctx.fillRect(-hgt * 0.11, -hgt * 0.72, hgt * 0.22, hgt * 0.16);
    } else if (name.includes('windmill')) {
      ctx.fillStyle = '#e8e0cc';
      ctx.fillRect(-hgt * 0.09, -hgt * 0.8, hgt * 0.18, hgt * 0.8);
      ctx.strokeStyle = '#5a4632';
      ctx.lineWidth = Math.max(2, hgt * 0.03);
      for (let k = 0; k < 4; k++) {
        const a = k * Math.PI / 2 + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, -hgt * 0.85);
        ctx.lineTo(Math.cos(a) * hgt * 0.42, -hgt * 0.85 + Math.sin(a) * hgt * 0.42);
        ctx.stroke();
      }
    } else {
      ctx.fillStyle = '#8d6e63';
      ctx.fillRect(-hgt * 0.3, -hgt * 0.62, hgt * 0.6, hgt * 0.62);
      ctx.fillStyle = '#b03a2e';
      ctx.beginPath();
      ctx.moveTo(-hgt * 0.38, -hgt * 0.62);
      ctx.lineTo(0, -hgt * 0.95);
      ctx.lineTo(hgt * 0.38, -hgt * 0.62);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffe9a8';
      ctx.fillRect(-hgt * 0.07, -hgt * 0.42, hgt * 0.14, hgt * 0.2);
    }
    ctx.restore();
  });
}

function drawRunway(ctx, s, project, time) {
  const r = s.route.runway;
  const sinH = Math.sin(r.heading);
  const cosH = Math.cos(r.heading);
  const corner = (along, across) => project(
    r.x + sinH * along + cosH * across,
    r.y + 2,
    r.z + cosH * along - sinH * across,
  );
  const a = corner(-r.length / 2, -r.width / 2);
  const b = corner(-r.length / 2, r.width / 2);
  const c = corner(r.length / 2, r.width / 2);
  const d = corner(r.length / 2, -r.width / 2);
  if (!a || !b || !c || !d) return;
  poly(ctx, [a, b, c, d], '#333a45');
  // Threshold stripes and centreline dashes.
  ctx.strokeStyle = '#f5f7fa';
  for (let i = -2; i <= 2; i++) {
    const p1 = corner(-r.length / 2 + 26, i * 11);
    const p2 = corner(-r.length / 2 + 96, i * 11);
    if (p1 && p2) {
      ctx.lineWidth = Math.max(1, 5 * p1.scale);
      ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
    }
  }
  for (let along = -r.length / 2 + 130; along < r.length / 2 - 40; along += 92) {
    const p1 = corner(along, 0);
    const p2 = corner(along + 48, 0);
    if (p1 && p2) {
      ctx.lineWidth = Math.max(1, 4 * p1.scale);
      ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
    }
  }
  // Edge lights blink so the strip reads from far away.
  for (let along = -r.length / 2; along <= r.length / 2; along += 90) {
    for (const across of [-r.width / 2 - 6, r.width / 2 + 6]) {
      const p = corner(along, across);
      if (!p) continue;
      ctx.beginPath();
      ctx.arc(p.x, p.y, clamp(5 * p.scale, 1.5, 7), 0, Math.PI * 2);
      ctx.fillStyle = Math.sin(time * 4 + along) > 0 ? '#ffe066' : '#ffb703';
      ctx.fill();
    }
  }
  const label = project(r.x, r.y + 90, r.z);
  if (label && label.f < 3600) {
    ctx.font = `700 ${clamp(22 * label.scale, 11, 26)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(10,24,40,0.72)';
    const text = s.ringIndex >= 12 ? 'LAND HERE' : 'RUNWAY';
    const tw = ctx.measureText(text).width + 18;
    ctx.fillRect(label.x - tw / 2, label.y - 18, tw, 26);
    ctx.fillStyle = '#ffe066';
    ctx.fillText(text, label.x, label.y);
  }
}

function drawRings(ctx, s, project, time) {
  const rings = s.route.rings
    .map((ring) => ({ ring, p: project(ring.x, ring.y, ring.z) }))
    .filter((e) => e.p && e.p.f < 5200)
    .sort((a, b) => b.p.f - a.p.f);
  for (const { ring, p } of rings) {
    const radiusPx = ring.radius * p.scale;
    if (radiusPx < 4) continue;
    const isNext = ring.index === s.ringIndex;
    const colour = ring.done ? '#51e07a' : isNext ? '#ffd60a' : '#35d3f4';
    // Beacon pillar under the next ring.
    if (isNext) {
      const ground = project(ring.x, terrainHeight(s.districtIndex, ring.x, ring.z), ring.z);
      if (ground) {
        const grad = ctx.createLinearGradient(0, p.y, 0, ground.y);
        grad.addColorStop(0, 'rgba(255,214,10,0.5)');
        grad.addColorStop(1, 'rgba(255,214,10,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(p.x - radiusPx * 0.16, p.y, radiusPx * 0.32, ground.y - p.y);
      }
    }
    const pulse = isNext ? 1 + Math.sin(time * 5) * 0.045 : 1;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, radiusPx * pulse, radiusPx * 0.92 * pulse, -s.bank * 0.4, 0, Math.PI * 2);
    ctx.strokeStyle = colour;
    ctx.globalAlpha = ring.done ? 0.45 : 0.96;
    ctx.lineWidth = clamp(radiusPx * 0.13, 2.5, 17);
    ctx.shadowColor = colour;
    ctx.shadowBlur = isNext ? 22 : 9;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
    // Gust chevrons on the ring show which way the wind flips.
    if (isNext && radiusPx > 26) {
      ctx.fillStyle = '#12304d';
      ctx.font = `900 ${clamp(radiusPx * 0.34, 13, 34)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(ring.gust > 0 ? 'GUST →' : '← GUST', p.x, p.y - radiusPx - 10);
      ctx.font = `800 ${clamp(radiusPx * 0.3, 12, 30)}px system-ui, sans-serif`;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(String(ring.index + 1), p.x, p.y + radiusPx * 0.12);
    }
  }
}

function drawClouds(ctx, s, project) {
  for (let i = 0; i < 26; i++) {
    const x = s.route.district.origin[0] + (hashNoise(i, 4) - 0.5) * 9000;
    const z = s.route.district.origin[1] + (hashNoise(9, i) - 0.5) * 9000;
    const y = 760 + hashNoise(i, 8) * 320;
    const p = project(x, y, z);
    if (!p || p.f > 6000) continue;
    const r = 150 * p.scale;
    if (r < 6) continue;
    ctx.fillStyle = 'rgba(255,255,255,0.82)';
    for (const [ox, oy, rr] of [[0, 0, 1], [-0.8, 0.16, 0.68], [0.82, 0.14, 0.74], [0.2, -0.3, 0.62]]) {
      ctx.beginPath();
      ctx.ellipse(p.x + ox * r, p.y + oy * r * 0.5, r * rr, r * rr * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

export function drawPlane(ctx, w, h, s, time) {
  const cx = w / 2;
  const cy = h * 0.74 + Math.sin(s.pitch) * -30 + Math.sin(time * 2.1) * 3;
  const scale = Math.min(w, h) / 1010;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(s.bank * 0.62);
  ctx.scale(scale, scale);
  // Shadow-side wing, then lit wing: a chunky high-wing mail plane.
  const wing = (side, colour) => {
    ctx.beginPath();
    ctx.moveTo(side * 18, -6);
    ctx.lineTo(side * 252, 26);
    ctx.lineTo(side * 262, 52);
    ctx.lineTo(side * 30, 34);
    ctx.closePath();
    ctx.fillStyle = colour;
    ctx.fill();
    ctx.fillStyle = '#e4572e';
    ctx.fillRect(side > 0 ? 214 : -262, side > 0 ? 22 : 22, 48, 26);
  };
  wing(-1, '#d94f30');
  wing(1, '#f2704d');
  // Tailplane and fin.
  ctx.beginPath();
  ctx.moveTo(-96, 104); ctx.lineTo(96, 104); ctx.lineTo(74, 128); ctx.lineTo(-74, 128);
  ctx.closePath();
  ctx.fillStyle = '#d94f30';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-8, 44); ctx.lineTo(10, -34); ctx.lineTo(30, 46); ctx.lineTo(8, 118); ctx.lineTo(-14, 118);
  ctx.closePath();
  ctx.fillStyle = '#f7b731';
  ctx.fill();
  ctx.fillStyle = '#12304d';
  ctx.font = '900 25px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('✉', 8, 34);
  // Fuselage: cream body, teal cheatline, mail sacks behind the wing.
  const body = ctx.createLinearGradient(-46, 0, 46, 0);
  body.addColorStop(0, '#e8dcc0');
  body.addColorStop(0.5, '#fff6dd');
  body.addColorStop(1, '#d9c9a3');
  ctx.beginPath();
  ctx.ellipse(0, 42, 47, 104, 0, 0, Math.PI * 2);
  ctx.fillStyle = body;
  ctx.fill();
  ctx.fillStyle = '#128091';
  ctx.fillRect(-47, 58, 94, 15);
  ctx.fillStyle = '#8a6d3b';
  ctx.beginPath(); ctx.ellipse(-30, 96, 22, 17, -0.4, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(31, 98, 21, 16, 0.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff6dd';
  ctx.font = '900 17px system-ui, sans-serif';
  ctx.fillText('✉', -30, 102);
  ctx.fillText('✉', 31, 104);
  // Canopy glass with a pilot silhouette.
  const glass = ctx.createLinearGradient(0, -66, 0, 6);
  glass.addColorStop(0, '#bfe9ff');
  glass.addColorStop(1, '#2e6f9e');
  ctx.beginPath();
  ctx.ellipse(0, -26, 34, 46, 0, 0, Math.PI * 2);
  ctx.fillStyle = glass;
  ctx.fill();
  ctx.fillStyle = 'rgba(18,48,77,0.88)';
  ctx.beginPath(); ctx.arc(0, -34, 13, 0, Math.PI * 2); ctx.fill();
  ctx.fillRect(-15, -24, 30, 30);
  ctx.fillStyle = '#f7b731';
  ctx.fillRect(-15, -46, 30, 8);
  // Nose, spinner and blurred propeller disc.
  ctx.beginPath();
  ctx.ellipse(0, -74, 30, 26, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#e4572e';
  ctx.fill();
  ctx.save();
  ctx.translate(0, -92);
  ctx.rotate(time * 34);
  ctx.fillStyle = 'rgba(40,36,32,0.20)';
  ctx.beginPath(); ctx.ellipse(0, 0, 66, 9, 0, 0, Math.PI * 2); ctx.fill();
  ctx.rotate(Math.PI / 2);
  ctx.beginPath(); ctx.ellipse(0, 0, 52, 8, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.beginPath(); ctx.arc(0, -92, 13, 0, Math.PI * 2);
  ctx.fillStyle = '#ffd60a'; ctx.fill();
  // Fixed gear with spats.
  ctx.strokeStyle = '#3a3f47';
  ctx.lineWidth = 8;
  ctx.beginPath(); ctx.moveTo(-26, 74); ctx.lineTo(-58, 122); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(26, 74); ctx.lineTo(58, 122); ctx.stroke();
  ctx.fillStyle = '#22262d';
  ctx.beginPath(); ctx.ellipse(-62, 130, 17, 23, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(62, 130, 17, 23, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#f7b731';
  ctx.beginPath(); ctx.arc(-62, 130, 7, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(62, 130, 7, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function gauge(ctx, x, y, r, label, value, min, max, unit) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = '#101c28'; ctx.fill();
  ctx.lineWidth = 3; ctx.strokeStyle = '#8fa6b8'; ctx.stroke();
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.75 + i * Math.PI * 1.5 / 10;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * r * 0.78, y + Math.sin(a) * r * 0.78);
    ctx.lineTo(x + Math.cos(a) * r * 0.92, y + Math.sin(a) * r * 0.92);
    ctx.strokeStyle = '#d9ecf7'; ctx.lineWidth = 2; ctx.stroke();
  }
  const frac = clamp((value - min) / (max - min), 0, 1);
  const a = Math.PI * 0.75 + frac * Math.PI * 1.5;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8);
  ctx.strokeStyle = '#ffd60a'; ctx.lineWidth = 4; ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2);
  ctx.fillStyle = '#f4f7fa'; ctx.fill();
  ctx.fillStyle = '#bfe3f5';
  ctx.font = `700 ${Math.max(10, r * 0.24)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText(label, x, y + r * 0.52);
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 ${Math.max(11, r * 0.3)}px system-ui, sans-serif`;
  ctx.fillText(`${Math.round(value)}${unit}`, x, y + r * 0.82);
}

export function drawCockpit(ctx, w, h, s) {
  const panelY = h * 0.68;
  // Nose over the panel so the runway stays visible ahead.
  ctx.beginPath();
  ctx.ellipse(w / 2, panelY + 10, w * 0.062, h * 0.045, 0, Math.PI, Math.PI * 2);
  ctx.fillStyle = '#e4572e';
  ctx.fill();
  const grad = ctx.createLinearGradient(0, panelY, 0, h);
  grad.addColorStop(0, '#2b3a4a');
  grad.addColorStop(1, '#131e29');
  ctx.fillStyle = grad;
  ctx.fillRect(0, panelY, w, h - panelY);
  ctx.fillStyle = '#f7b731';
  ctx.fillRect(0, panelY, w, 5);
  const r = Math.min(74, h * 0.105);
  const gy = panelY + (h - panelY) * 0.52;
  const altFt = Math.max(0, (s.pos.y - terrainHeight(s.districtIndex, s.pos.x, s.pos.z)) * 3.2);
  gauge(ctx, w * 0.16, gy, r, 'ALT ft', altFt, 0, 3000, '');
  gauge(ctx, w * 0.32, gy, r, 'SPEED kt', s.speed * 1.15, 0, 240, '');
  // Artificial horizon in the middle.
  const hx = w * 0.5;
  ctx.save();
  ctx.beginPath(); ctx.arc(hx, gy, r, 0, Math.PI * 2); ctx.clip();
  ctx.translate(hx, gy);
  ctx.rotate(-s.bank);
  ctx.fillStyle = '#57a8d8';
  ctx.fillRect(-r * 1.4, -r * 1.4 + s.pitch * r * 1.1, r * 2.8, r * 1.4);
  ctx.fillStyle = '#8a6d3b';
  ctx.fillRect(-r * 1.4, s.pitch * r * 1.1, r * 2.8, r * 1.4);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(-r * 1.4, s.pitch * r * 1.1 - 2, r * 2.8, 4);
  ctx.restore();
  ctx.beginPath(); ctx.arc(hx, gy, r, 0, Math.PI * 2);
  ctx.lineWidth = 3; ctx.strokeStyle = '#8fa6b8'; ctx.stroke();
  ctx.strokeStyle = '#ffd60a'; ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(hx - r * 0.55, gy); ctx.lineTo(hx - r * 0.16, gy);
  ctx.lineTo(hx, gy + r * 0.14); ctx.lineTo(hx + r * 0.16, gy); ctx.lineTo(hx + r * 0.55, gy);
  ctx.stroke();
  gauge(ctx, w * 0.68, gy, r, 'HDG °', headingDegrees(s.heading), 0, 360, '°');
  gauge(ctx, w * 0.84, gy, r, 'FUEL %', s.fuel, 0, 100, '%');
  // Yoke.
  ctx.save();
  ctx.translate(w / 2, h * 0.97);
  ctx.rotate(s.bank * 0.8);
  ctx.strokeStyle = '#0d141c';
  ctx.lineWidth = 16;
  ctx.beginPath(); ctx.arc(0, 0, w * 0.055, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
  ctx.restore();
}

function panel(ctx, x, y, w, h) {
  ctx.fillStyle = 'rgba(9,25,42,0.78)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 12);
  ctx.fill();
  ctx.strokeStyle = 'rgba(160,210,240,0.55)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

export function drawHud(ctx, w, h, s, ui) {
  const altFt = Math.max(0, Math.round((s.pos.y - terrainHeight(s.districtIndex, s.pos.x, s.pos.z)) * 3.2));
  const speedKt = Math.round(s.speed * 1.15);
  const hdg = headingDegrees(s.heading);
  // Top instrument strip: altitude, speed, heading always on the HUD.
  panel(ctx, w / 2 - 330, 14, 660, 74);
  ctx.textAlign = 'center';
  const cells = [
    ['ALTITUDE', `${altFt} ft`],
    ['SPEED', `${speedKt} kt`],
    ['HEADING', `${String(hdg).padStart(3, '0')}° ${compassPoint(hdg)}`],
    ['SCORE', String(s.score)],
  ];
  cells.forEach(([label, value], i) => {
    const x = w / 2 - 248 + i * 166;
    ctx.fillStyle = '#9fd0ee';
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText(label, x, 38);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 30px system-ui, sans-serif';
    ctx.fillText(value, x, 72);
  });
  // Compass tape under the strip.
  ctx.fillStyle = 'rgba(9,25,42,0.6)';
  ctx.fillRect(w / 2 - 220, 94, 440, 26);
  ctx.font = '800 15px system-ui, sans-serif';
  for (let d = -60; d <= 60; d += 15) {
    const deg = ((hdg + d) % 360 + 360) % 360;
    const x = w / 2 + d * 3.4;
    ctx.fillStyle = deg % 90 === 0 ? '#ffd60a' : '#cfe8f7';
    ctx.fillText(deg % 45 === 0 ? compassPoint(deg) : String(Math.round(deg / 10)), x, 113);
  }
  ctx.fillStyle = '#ffd60a';
  ctx.beginPath();
  ctx.moveTo(w / 2 - 7, 94); ctx.lineTo(w / 2 + 7, 94); ctx.lineTo(w / 2, 104);
  ctx.closePath(); ctx.fill();

  // Left: district, cargo, ring pips.
  panel(ctx, 16, 14, 296, 118);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffd60a';
  ctx.font = '900 21px system-ui, sans-serif';
  ctx.fillText(s.route.district.name.toUpperCase(), 32, 44);
  ctx.fillStyle = '#d7ecf8';
  ctx.font = '600 15px system-ui, sans-serif';
  ctx.fillText(`Cargo: ${s.route.district.cargo} · ${s.route.district.weather}`, 32, 68);
  for (let i = 0; i < 12; i++) {
    ctx.beginPath();
    ctx.arc(40 + i * 19, 96, 7, 0, Math.PI * 2);
    ctx.fillStyle = i < s.ringIndex ? '#51e07a' : i === s.ringIndex ? '#ffd60a' : 'rgba(255,255,255,0.3)';
    ctx.fill();
  }
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 15px system-ui, sans-serif';
  ctx.fillText(`RINGS ${s.ringIndex}/12`, 32, 122);

  // Right: fuel, hull, throttle, gust direction.
  panel(ctx, w - 268, 14, 252, 150);
  const bar = (label, frac, colour, y) => {
    ctx.fillStyle = '#d7ecf8';
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(label, w - 248, y + 4);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(w - 168, y - 8, 132, 13);
    ctx.fillStyle = colour;
    ctx.fillRect(w - 168, y - 8, 132 * clamp(frac, 0, 1), 13);
  };
  bar('FUEL', s.fuel / 100, s.fuel < 22 ? '#ef476f' : '#51e07a', 42);
  bar('HULL', s.hull / 100, s.hull < 35 ? '#ef476f' : '#35d3f4', 68);
  bar('THROTTLE', s.throttle, '#ffd60a', 94);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 19px system-ui, sans-serif';
  ctx.fillText(s.gustDir > 0 ? 'GUST →→' : '←← GUST', w - 248, 132);
  ctx.fillStyle = '#9fd0ee';
  ctx.font = '600 13px system-ui, sans-serif';
  ctx.fillText(s.gustPower > 4 ? 'SLINGSHOT!' : 'flips at next ring', w - 138, 132);
  if (s.combo > 1) {
    ctx.fillStyle = '#ffd60a';
    ctx.font = '900 18px system-ui, sans-serif';
    ctx.fillText(`COMBO ×${s.combo}`, w - 248, 156);
  }

  // Target arrow + distance, clamped to the screen edge.
  const bearing = targetBearing(s);
  const ax = clamp(w / 2 + Math.sin(bearing.relative) * w * 0.42, 70, w - 70);
  const ay = clamp(h * 0.34 - Math.cos(bearing.relative) * 60, 140, h * 0.6);
  ctx.save();
  ctx.translate(ax, ay);
  ctx.rotate(bearing.relative);
  ctx.beginPath();
  ctx.moveTo(0, -20); ctx.lineTo(13, 12); ctx.lineTo(0, 4); ctx.lineTo(-13, 12);
  ctx.closePath();
  ctx.fillStyle = '#ffd60a';
  ctx.shadowColor = '#ffd60a';
  ctx.shadowBlur = 12;
  ctx.fill();
  ctx.restore();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 16px system-ui, sans-serif';
  ctx.fillText(`${bearing.label} ${Math.round(bearing.distance)}m`, ax, ay + 38);

  if (s.stall) {
    ctx.fillStyle = 'rgba(200,30,50,0.88)';
    ctx.fillRect(w / 2 - 130, h * 0.2, 260, 44);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 27px system-ui, sans-serif';
    ctx.fillText('⚠ STALL', w / 2, h * 0.2 + 32);
  }
  if (s.messageTime > 0 && s.message) {
    ctx.font = '800 21px system-ui, sans-serif';
    const tw = ctx.measureText(s.message).width + 36;
    const msgY = ui.camera === 'cockpit' ? h * 0.6 : h - 76;
    panel(ctx, w / 2 - tw / 2, msgY, tw, 46);
    ctx.fillStyle = '#ffeeb0';
    ctx.fillText(s.message, w / 2, msgY + 30);
  }
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = '600 13px system-ui, sans-serif';
  ctx.fillText(ui.camera === 'cockpit' ? 'C chase view · P pause · M mute' : 'C cockpit · P pause · M mute', 16, h - 14);
}

export function drawScene(ctx, w, h, s, ui, time) {
  ctx.save();
  if (s.shake > 0) {
    ctx.translate((Math.random() - 0.5) * s.shake * 14, (Math.random() - 0.5) * s.shake * 10);
  }
  drawSky(ctx, w, h, s, time);
  const project = projector(s, w, h);
  drawTerrain(ctx, w, h, s, project);
  drawScatter(ctx, s, project);
  drawLandmarks(ctx, s, project);
  drawRunway(ctx, s, project, time);
  drawRings(ctx, s, project, time);
  drawClouds(ctx, s, project);
  if (ui.camera === 'cockpit') drawCockpit(ctx, w, h, s);
  else drawPlane(ctx, w, h, s, time);
  ctx.restore();
  drawHud(ctx, w, h, s, ui);
}
