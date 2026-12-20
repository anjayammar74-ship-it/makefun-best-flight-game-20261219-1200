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
  // Layered distant peaks so the horizon has depth, not a flat band.
  ctx.fillStyle = 'rgba(90,120,160,0.35)';
  ctx.beginPath();
  ctx.moveTo(0, horizon + 30);
  for (let x = 0; x <= w; x += 46) {
    const peak = Math.abs(Math.sin(x * 0.006 + s.heading * 2.2)) * 74
      + Math.abs(Math.sin(x * 0.017 + 1.7)) * 30;
    ctx.lineTo(x, horizon + 26 - peak);
  }
  ctx.lineTo(w, horizon + 34);
  ctx.lineTo(0, horizon + 34);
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
    // Near-cell surface detail: field furrows, wave glints, street
    // grid, snow sparkle — the ground stops reading as flat facets.
    if (c.dist < 1500) {
      const cxp = (corners[0].x + corners[2].x) / 2;
      const cyp = (corners[0].y + corners[2].y) / 2;
      const sz = Math.abs(corners[2].x - corners[0].x);
      const seed = hashNoise(c.x * 0.03, c.z * 0.03);
      ctx.strokeStyle = d.id === 'city' ? 'rgba(255,220,140,0.5)'
        : d.id === 'coast' && midH < 3 ? 'rgba(255,255,255,0.34)'
        : 'rgba(0,0,0,0.16)';
      ctx.lineWidth = 1.4;
      for (let k = -1; k <= 1; k++) {
        ctx.beginPath();
        ctx.moveTo(cxp - sz * 0.42, cyp + k * sz * 0.16 + seed * 4);
        ctx.lineTo(cxp + sz * 0.42, cyp + k * sz * 0.16 - seed * 4);
        ctx.stroke();
      }
      if (d.id === 'snow' || (d.id === 'coast' && midH < 3)) {
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.beginPath();
        ctx.arc(cxp + (seed - 0.5) * sz * 0.6, cyp + (hashNoise(c.z, c.x) - 0.5) * sz * 0.3, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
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
      // Flat-top butte with rock strata bands and a lit face.
      ctx.fillStyle = '#a85f38';
      ctx.beginPath();
      ctx.moveTo(it.p.x - wid, it.p.y);
      ctx.lineTo(it.p.x - wid * 0.55, it.p.y - hgt);
      ctx.lineTo(it.p.x + wid * 0.55, it.p.y - hgt);
      ctx.lineTo(it.p.x + wid, it.p.y);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,205,150,0.55)';
      ctx.beginPath();
      ctx.moveTo(it.p.x, it.p.y);
      ctx.lineTo(it.p.x + wid * 0.55, it.p.y - hgt);
      ctx.lineTo(it.p.x + wid, it.p.y);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(110,55,25,0.6)';
      ctx.lineWidth = Math.max(1, hgt * 0.035);
      for (const f of [0.3, 0.55, 0.8]) {
        const yy = it.p.y - hgt * f;
        const ww = wid * (1 - f * 0.42);
        ctx.beginPath(); ctx.moveTo(it.p.x - ww, yy); ctx.lineTo(it.p.x + ww, yy); ctx.stroke();
      }
      ctx.fillStyle = '#e8bd82';
      ctx.fillRect(it.p.x - wid * 0.55, it.p.y - hgt - Math.max(2, hgt * 0.05), wid * 1.1, Math.max(2, hgt * 0.05));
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
    // Outer halo ring + white core so the target reads at a glance,
    // even shrunk to contact-sheet size.
    if (isNext) {
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, radiusPx * 1.16 * pulse, radiusPx * 1.07 * pulse, -s.bank * 0.4, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,122,89,0.6)';
      ctx.lineWidth = clamp(radiusPx * 0.04, 1.5, 6);
      ctx.stroke();
      // Rotating gust chevrons around the rim point the flip direction.
      ctx.fillStyle = '#ff7a59';
      for (let k = 0; k < 6; k++) {
        const a = k * Math.PI / 3 + time * 1.6 * ring.gust;
        const cxp = p.x + Math.cos(a) * radiusPx * 1.16;
        const cyp = p.y + Math.sin(a) * radiusPx * 1.07;
        ctx.save();
        ctx.translate(cxp, cyp);
        ctx.rotate(a + Math.PI / 2 * ring.gust);
        const cs = clamp(radiusPx * 0.08, 3, 11);
        ctx.beginPath();
        ctx.moveTo(0, -cs); ctx.lineTo(cs * 0.8, cs); ctx.lineTo(-cs * 0.8, cs);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, radiusPx * pulse, radiusPx * 0.92 * pulse, -s.bank * 0.4, 0, Math.PI * 2);
    ctx.strokeStyle = colour;
    ctx.globalAlpha = ring.done ? 0.45 : 0.96;
    ctx.lineWidth = clamp(radiusPx * 0.15, 2.5, 19);
    ctx.shadowColor = colour;
    ctx.shadowBlur = isNext ? 26 : 9;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
    if (isNext) {
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, radiusPx * 0.86 * pulse, radiusPx * 0.79 * pulse, -s.bank * 0.4, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = clamp(radiusPx * 0.045, 1.5, 6);
      ctx.stroke();
    }
    // Gust chevrons on the ring show which way the wind flips.
    if (isNext && radiusPx > 26 && s.burst <= 0.45) {
      ctx.font = `900 ${clamp(radiusPx * 0.34, 13, 34)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      const label = ring.gust > 0 ? 'GUST FLIPS →' : '← GUST FLIPS';
      const tw = ctx.measureText(label).width + 30;
      const ly = p.y - radiusPx * 1.28 - 16;
      ctx.fillStyle = 'rgba(9,25,42,0.82)';
      ctx.beginPath();
      ctx.roundRect(p.x - tw / 2, ly - clamp(radiusPx * 0.34, 13, 34), tw, clamp(radiusPx * 0.34, 13, 34) + 18, 12);
      ctx.fill();
      ctx.fillStyle = '#ffd60a';
      ctx.fillText(label, p.x, ly);
      ctx.font = `800 ${clamp(radiusPx * 0.3, 12, 30)}px system-ui, sans-serif`;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(String(ring.index + 1), p.x, p.y + radiusPx * 0.12);
    }
  }
}

// Twin contrails streaming off the wingtips, brightening into a gold
// ribbon while the slingshot burst lasts: speed you can see.
function drawContrails(ctx, s, project) {
  void project;
  if (s.trail.length < 4) return;
  // Ribbons stream from the wingtips toward the viewer, widening and
  // turning gold while the slingshot burst lasts.
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  const scale = Math.min(w, h) / 1010;
  const cy = h * 0.74 + Math.sin(s.pitch) * -30;
  for (const side of [-1, 1]) {
    const tipX = w / 2 + side * 252 * scale * Math.cos(s.bank * 0.62);
    const tipY = cy + 40 * scale + side * Math.sin(s.bank * 0.62) * 252 * scale;
    for (const [width, alpha] of [[15, 0.16], [8, 0.32], [3.5, 0.6]]) {
      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.bezierCurveTo(
        tipX + side * 60 * scale, tipY + h * 0.1,
        tipX + side * (120 + s.burst * 90) * scale, tipY + h * 0.2,
        tipX + side * (190 + s.burst * 150) * scale, h + 12,
      );
      ctx.strokeStyle = s.burst > 0.15
        ? `rgba(255,214,10,${alpha + s.burst * 0.25})`
        : `rgba(255,255,255,${alpha})`;
      ctx.lineWidth = width * (0.7 + s.burst * 0.7);
      ctx.lineCap = 'round';
      ctx.stroke();
    }
  }
  // Slingshot shockwave ring expanding from the plane on a flip.
  if (s.burst > 0.05) {
    const r = (1 - s.burst) * 340 + 60;
    ctx.beginPath();
    ctx.ellipse(ctx.canvas.width / 2, ctx.canvas.height * 0.62, r, r * 0.42, 0, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(255,214,10,${s.burst * 0.75})`;
    ctx.lineWidth = 6;
    ctx.stroke();
  }
}

// Golden mail stars: glowing envelope-stars on the rich line.
function drawMailStars(ctx, s, project, time) {
  for (const star of s.route.stars) {
    if (star.taken) continue;
    const p = project(star.x, star.y + Math.sin(time * 2.4 + star.index) * 8, star.z);
    if (!p || p.f > 4200) continue;
    const r = clamp(34 * p.scale, 7, 52);
    const halo = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, r * 2.1);
    halo.addColorStop(0, 'rgba(255,224,102,0.85)');
    halo.addColorStop(1, 'rgba(255,224,102,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(p.x - r * 2.1, p.y - r * 2.1, r * 4.2, r * 4.2);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.sin(time * 1.8 + star.index * 2) * 0.22);
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = -Math.PI / 2 + k * Math.PI / 5;
      const rr = k % 2 === 0 ? r : r * 0.48;
      if (k === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fillStyle = '#ffd60a';
    ctx.shadowColor = '#ffb703';
    ctx.shadowBlur = 18;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#b3541e';
    ctx.lineWidth = Math.max(1.5, r * 0.07);
    ctx.stroke();
    ctx.fillStyle = '#12304d';
    ctx.font = `900 ${Math.max(9, r * 0.62)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('✉', 0, r * 0.24);
    ctx.restore();
  }
}

// Gust storm cells: translucent spinning funnels with debris and a
// rain shaft — danger you can see through, not a solid chimney.
function drawStormCells(ctx, s, project, time) {
  for (const storm of s.route.storms) {
    const base = project(storm.x, storm.y, storm.z);
    const top = project(storm.x, storm.top, storm.z);
    if (!base || !top || base.f > 4600) continue;
    const wid = clamp(storm.radius * base.scale, 8, 104);
    // Rain shaft behind the funnel.
    ctx.fillStyle = 'rgba(120,140,190,0.18)';
    ctx.beginPath();
    ctx.moveTo(top.x - wid * 1.15, top.y + 6);
    ctx.lineTo(top.x + wid * 1.15, top.y + 6);
    ctx.lineTo(base.x + wid * 0.8, base.y);
    ctx.lineTo(base.x - wid * 0.8, base.y);
    ctx.closePath();
    ctx.fill();
    // Funnel: wide at the cloud, narrow at the ground, translucent.
    const grad = ctx.createLinearGradient(0, top.y, 0, base.y);
    grad.addColorStop(0, 'rgba(52,60,96,0.55)');
    grad.addColorStop(0.6, 'rgba(84,94,140,0.38)');
    grad.addColorStop(1, 'rgba(130,140,180,0.22)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(top.x - wid * 0.72, top.y);
    for (let k = 1; k <= 6; k++) {
      const f = k / 6;
      const sway = Math.sin(time * 2.6 * storm.spin + f * 7 + storm.index) * wid * 0.16 * f;
      ctx.lineTo(base.x - wid * (0.72 - f * 0.46) + sway, top.y + (base.y - top.y) * f);
    }
    for (let k = 6; k >= 0; k--) {
      const f = k / 6;
      const sway = Math.sin(time * 2.6 * storm.spin + f * 7 + storm.index) * wid * 0.16 * f;
      ctx.lineTo(base.x + wid * (0.72 - f * 0.46) + sway, top.y + (base.y - top.y) * f);
    }
    ctx.closePath();
    ctx.fill();
    // Spiral bands + orbiting debris.
    ctx.strokeStyle = 'rgba(205,220,255,0.65)';
    ctx.lineWidth = Math.max(2, wid * 0.045);
    for (let band = 0; band < 5; band++) {
      const f = (band + ((time * 0.4 * storm.spin + storm.index) % 1)) / 5;
      const yy = top.y + (base.y - top.y) * f;
      ctx.beginPath();
      ctx.ellipse(base.x, yy, wid * (0.74 - f * 0.44), wid * 0.13, 0, 0.15, Math.PI - 0.15);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(60,52,40,0.8)';
    for (let k = 0; k < 9; k++) {
      const a = time * 3.4 * storm.spin + k * 2.4 + storm.index;
      const f = 0.25 + hashNoise(k, storm.index * 7) * 0.65;
      const yy = top.y + (base.y - top.y) * f;
      ctx.beginPath();
      ctx.arc(base.x + Math.cos(a) * wid * (0.8 - f * 0.4), yy + Math.sin(a) * wid * 0.1,
        Math.max(1.6, wid * 0.045), 0, Math.PI * 2);
      ctx.fill();
    }
    // Storm cap cloud, lighter and flatter than before.
    ctx.fillStyle = 'rgba(44,52,84,0.72)';
    for (const [ox, rr] of [[-0.62, 0.5], [0, 0.72], [0.62, 0.54]]) {
      ctx.beginPath();
      ctx.ellipse(top.x + ox * wid, top.y - wid * 0.08, wid * rr, wid * 0.24, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    if (Math.sin(time * 7 + storm.index * 13) > 0.93) {
      ctx.strokeStyle = '#ffe66d';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(top.x, top.y);
      ctx.lineTo(top.x - wid * 0.22, (top.y + base.y) / 2);
      ctx.lineTo(top.x + wid * 0.1, (top.y + base.y) / 2 + 14);
      ctx.lineTo(top.x - wid * 0.3, base.y);
      ctx.stroke();
    }
  }
}

// Parcel-drop bullseyes on the ground: red/white rings, a flag whose
// pennant streams with the gust, and a light pillar on the next one.
function drawDrops(ctx, s, project, time) {
  const next = s.route.drops.find((d) => !d.done);
  for (const d of s.route.drops) {
    const p = project(d.x, d.y + 2, d.z);
    if (!p || p.f > 5200) continue;
    const r = clamp(d.radius * p.scale, 5, 190);
    if (d === next) {
      const top = project(d.x, d.y + 330, d.z);
      if (top) {
        const grad = ctx.createLinearGradient(0, top.y, 0, p.y);
        grad.addColorStop(0, 'rgba(255,90,90,0)');
        grad.addColorStop(1, 'rgba(255,90,90,0.4)');
        ctx.fillStyle = grad;
        ctx.fillRect(p.x - r * 0.1, top.y, r * 0.2, p.y - top.y);
      }
    }
    const rings = d.done
      ? ['rgba(81,224,122,0.85)', 'rgba(255,255,255,0.85)', 'rgba(81,224,122,0.9)']
      : ['rgba(228,57,70,0.9)', 'rgba(255,255,255,0.92)', 'rgba(228,57,70,0.95)'];
    rings.forEach((colour, i) => {
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, r * (1 - i * 0.3), r * 0.34 * (1 - i * 0.3), 0, 0, Math.PI * 2);
      ctx.fillStyle = colour;
      ctx.fill();
    });
    ctx.fillStyle = d.done ? '#1d7a3a' : '#c1121f';
    ctx.font = `900 ${clamp(r * 0.34, 9, 30)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(d.done ? '✓' : '✉', p.x, p.y + clamp(r * 0.12, 3, 10));
    // Flag pole + pennant streaming in the gust direction.
    const poleH = clamp(120 * p.scale, 12, 110);
    ctx.strokeStyle = '#3a3f47';
    ctx.lineWidth = Math.max(2, r * 0.035);
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x, p.y - poleH); ctx.stroke();
    const flutter = Math.sin(time * 9 + d.index * 3) * poleH * 0.06;
    ctx.fillStyle = '#ffd60a';
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - poleH);
    ctx.lineTo(p.x + s.gustDir * poleH * 0.52, p.y - poleH * 0.9 + flutter);
    ctx.lineTo(p.x, p.y - poleH * 0.78);
    ctx.closePath();
    ctx.fill();
    if (p.f < 2600) {
      ctx.font = `800 ${clamp(17 * p.scale, 10, 19)}px system-ui, sans-serif`;
      const label = d.done ? `${d.name} ✓` : `DROP ✉ ${d.name} — X`;
      const tw = ctx.measureText(label).width + 16;
      ctx.fillStyle = 'rgba(9,25,42,0.78)';
      ctx.beginPath();
      ctx.roundRect(p.x - tw / 2, p.y - poleH - 34, tw, 24, 8);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(label, p.x, p.y - poleH - 17);
    }
  }
}

// Parcels under parachutes (falling) and landed parcels on the ground.
function drawParcels(ctx, s, project, time) {
  const drawOne = (p, falling) => {
    const q = project(p.x, p.y, p.z);
    if (!q || q.f > 4200) return;
    const r = clamp(26 * q.scale, 6, 44);
    if (falling) {
      const sway = Math.sin(time * 2.2 + p.x * 0.01) * r * 0.24;
      // Striped canopy.
      for (let k = 0; k < 5; k++) {
        ctx.fillStyle = k % 2 ? '#f4f1e8' : '#e4572e';
        ctx.beginPath();
        ctx.ellipse(q.x + sway, q.y - r * 1.7, r * (1 - Math.abs(k - 2) * 0.16), r * 0.62,
          0, Math.PI + k * Math.PI / 5, Math.PI + (k + 1) * Math.PI / 5);
        ctx.lineTo(q.x + sway, q.y - r * 1.7);
        ctx.closePath();
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(40,36,32,0.75)';
      ctx.lineWidth = Math.max(1, r * 0.05);
      for (const ox of [-0.85, -0.3, 0.3, 0.85]) {
        ctx.beginPath();
        ctx.moveTo(q.x + sway + ox * r, q.y - r * 1.62);
        ctx.lineTo(q.x, q.y - r * 0.42);
        ctx.stroke();
      }
    }
    // The parcel box itself, tape cross on top.
    ctx.fillStyle = '#c98f4e';
    ctx.fillRect(q.x - r * 0.52, q.y - r * 0.42, r * 1.04, r * 0.84);
    ctx.strokeStyle = '#8a5a24';
    ctx.lineWidth = Math.max(1, r * 0.07);
    ctx.strokeRect(q.x - r * 0.52, q.y - r * 0.42, r * 1.04, r * 0.84);
    ctx.beginPath();
    ctx.moveTo(q.x, q.y - r * 0.42); ctx.lineTo(q.x, q.y + r * 0.42);
    ctx.stroke();
    ctx.fillStyle = '#12304d';
    ctx.font = `900 ${Math.max(8, r * 0.52)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('✉', q.x, q.y + r * 0.2);
  };
  for (const p of s.landedParcels) drawOne(p, false);
  for (const p of s.falling) drawOne(p, true);
}

// Wind streaks racing past the canopy in the gust's direction, plus
// district weather: snow, dust, lantern embers, sea spray, mist, pollen.
function drawWindAndWeather(ctx, w, h, s, time) {
  const dir = s.gustDir;
  ctx.lineCap = 'round';
  for (let i = 0; i < 26; i++) {
    const seed = hashNoise(i * 7.3, 2.9);
    const speed = 0.25 + seed * 0.5 + s.gustPower * 0.012;
    let fx = (seed + time * speed * dir) % 1;
    if (fx < 0) fx += 1;
    const x = fx * w;
    const y = h * (0.14 + hashNoise(i, 8.1) * 0.62);
    const len = 34 + seed * 70 + s.gustPower * 1.6;
    ctx.strokeStyle = s.gustPower > 4
      ? 'rgba(255,224,102,0.75)' : 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + len * dir, y + len * 0.08);
    ctx.stroke();
  }
  const kind = s.route.district.id;
  const count = kind === 'snow' ? 90 : kind === 'city' ? 46 : 56;
  for (let i = 0; i < count; i++) {
    const seed = hashNoise(i * 3.7, 5.3);
    const fall = kind === 'city' ? -0.03 : 0.1 + seed * 0.14;
    let fy = (hashNoise(i, 1.7) + time * fall) % 1;
    if (fy < 0) fy += 1;
    let fx = (seed + time * 0.045 * dir + Math.sin(time + i) * 0.012) % 1;
    if (fx < 0) fx += 1;
    const x = fx * w;
    const y = fy * h;
    if (kind === 'snow') {
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.beginPath(); ctx.arc(x, y, 2.4 + seed * 2.6, 0, Math.PI * 2); ctx.fill();
    } else if (kind === 'mesa') {
      ctx.fillStyle = 'rgba(214,150,90,0.55)';
      ctx.beginPath(); ctx.arc(x, y, 2 + seed * 3, 0, Math.PI * 2); ctx.fill();
    } else if (kind === 'city') {
      ctx.fillStyle = 'rgba(255,214,120,0.9)';
      ctx.shadowColor = '#ffb703'; ctx.shadowBlur = 8;
      ctx.beginPath(); ctx.arc(x, y, 2.2 + seed * 2, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
    } else if (kind === 'pine') {
      ctx.fillStyle = 'rgba(180,230,160,0.75)';
      ctx.beginPath(); ctx.ellipse(x, y, 4, 2, seed * 3, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.beginPath(); ctx.arc(x, y, 1.8 + seed * 2, 0, Math.PI * 2); ctx.fill();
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
  // Wing struts, aileron hinge lines and mail roundels: built, not flat.
  ctx.strokeStyle = 'rgba(90,40,20,0.65)';
  ctx.lineWidth = 5;
  for (const side of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(side * 30, 66); ctx.lineTo(side * 150, 34); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(side * 30, 66); ctx.lineTo(side * 205, 40); ctx.stroke();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = 'rgba(120,50,25,0.55)';
    ctx.beginPath(); ctx.moveTo(side * 120, 16); ctx.lineTo(side * 126, 44); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(side * 185, 22); ctx.lineTo(side * 190, 48); ctx.stroke();
    ctx.strokeStyle = 'rgba(90,40,20,0.65)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(side * 158, 31, 17, 0, Math.PI * 2);
    ctx.fillStyle = '#fff6dd';
    ctx.fill();
    ctx.fillStyle = '#12304d';
    ctx.font = '900 17px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('✉', side * 158, 37);
  }
  // Blinking nav lights on the wingtips.
  const blink = Math.sin(time * 6) > 0.2;
  ctx.fillStyle = blink ? '#ff3b30' : 'rgba(255,59,48,0.35)';
  ctx.beginPath(); ctx.arc(-258, 40, 7, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = blink ? '#30d158' : 'rgba(48,209,88,0.35)';
  ctx.beginPath(); ctx.arc(258, 40, 7, 0, Math.PI * 2); ctx.fill();
  // Exhaust puffs trailing the cowling.
  for (let k = 0; k < 4; k++) {
    const f = ((time * 1.7 + k * 0.25) % 1);
    ctx.fillStyle = `rgba(240,244,248,${0.34 * (1 - f)})`;
    ctx.beginPath();
    ctx.arc(-38 - f * 26, -46 + f * 96, 5 + f * 13, 0, Math.PI * 2);
    ctx.fill();
  }
  // Next parcel slung under the belly, ready for the X key.
  if (s.parcels > 0) {
    ctx.fillStyle = '#c98f4e';
    ctx.fillRect(-21, 128, 42, 30);
    ctx.strokeStyle = '#8a5a24';
    ctx.lineWidth = 3;
    ctx.strokeRect(-21, 128, 42, 30);
    ctx.beginPath(); ctx.moveTo(0, 128); ctx.lineTo(0, 158); ctx.stroke();
    ctx.fillStyle = '#12304d';
    ctx.font = '900 16px system-ui, sans-serif';
    ctx.fillText('✉', 0, 150);
  }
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
  // Top instrument strip: altitude, speed, heading always on the HUD,
  // compact so the flying, not the furniture, fills the frame.
  panel(ctx, w / 2 - 252, 10, 504, 58);
  ctx.textAlign = 'center';
  const cells = [
    ['ALTITUDE', `${altFt} ft`],
    ['SPEED', `${speedKt} kt`],
    ['HEADING', `${String(hdg).padStart(3, '0')}° ${compassPoint(hdg)}`],
    ['SCORE', String(s.score)],
  ];
  cells.forEach(([label, value], i) => {
    const x = w / 2 - 189 + i * 126;
    ctx.fillStyle = '#9fd0ee';
    ctx.font = '700 11px system-ui, sans-serif';
    ctx.fillText(label, x, 28);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 25px system-ui, sans-serif';
    ctx.fillText(value, x, 57);
  });
  // Compass tape under the strip.
  ctx.fillStyle = 'rgba(9,25,42,0.55)';
  ctx.fillRect(w / 2 - 170, 72, 340, 22);
  ctx.font = '800 13px system-ui, sans-serif';
  for (let d = -60; d <= 60; d += 15) {
    const deg = ((hdg + d) % 360 + 360) % 360;
    const x = w / 2 + d * 2.65;
    ctx.fillStyle = deg % 90 === 0 ? '#ffd60a' : '#cfe8f7';
    ctx.fillText(deg % 45 === 0 ? compassPoint(deg) : String(Math.round(deg / 10)), x, 88);
  }
  ctx.fillStyle = '#ffd60a';
  ctx.beginPath();
  ctx.moveTo(w / 2 - 6, 72); ctx.lineTo(w / 2 + 6, 72); ctx.lineTo(w / 2, 81);
  ctx.closePath(); ctx.fill();

  // Left: district, cargo, ring pips.
  panel(ctx, 12, 10, 248, 128);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffd60a';
  ctx.font = '900 19px system-ui, sans-serif';
  ctx.fillText(s.route.district.name.toUpperCase(), 26, 37);
  ctx.fillStyle = '#d7ecf8';
  ctx.font = '600 13px system-ui, sans-serif';
  ctx.fillText(`Cargo: ${s.route.district.cargo} · ${s.route.district.weather}`, 26, 58);
  for (let i = 0; i < 12; i++) {
    ctx.beginPath();
    ctx.arc(33 + i * 17, 80, 6, 0, Math.PI * 2);
    ctx.fillStyle = i < s.ringIndex ? '#51e07a' : i === s.ringIndex ? '#ffd60a' : 'rgba(255,255,255,0.3)';
    ctx.fill();
  }
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 14px system-ui, sans-serif';
  ctx.fillText(`RINGS ${s.ringIndex}/12 · ★ ${s.stars}/6`, 26, 104);
  ctx.fillStyle = '#ffb3ab';
  ctx.fillText(`✉ DROPS ${s.dropsDone}/4 · parcels ${s.parcels} (X)`, 26, 126);

  // Right: fuel, hull, throttle, gust direction.
  panel(ctx, w - 224, 10, 212, 124);
  const bar = (label, frac, colour, y) => {
    ctx.fillStyle = '#d7ecf8';
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(label, w - 208, y + 4);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(w - 136, y - 8, 108, 12);
    ctx.fillStyle = colour;
    ctx.fillRect(w - 136, y - 8, 108 * clamp(frac, 0, 1), 12);
  };
  bar('FUEL', s.fuel / 100, s.fuel < 22 ? '#ef476f' : '#51e07a', 34);
  bar('HULL', s.hull / 100, s.hull < 35 ? '#ef476f' : '#35d3f4', 56);
  bar('THROTTLE', s.throttle, '#ffd60a', 78);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 17px system-ui, sans-serif';
  ctx.fillText(s.gustDir > 0 ? 'GUST →→' : '←← GUST', w - 208, 108);
  ctx.fillStyle = s.gustPower > 4 ? '#ffd60a' : '#9fd0ee';
  ctx.font = '800 13px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(s.gustPower > 4 ? 'SLINGSHOT!' : 'flips at ring', w - 24, 108);
  ctx.textAlign = 'left';
  if (s.combo > 1) {
    ctx.fillStyle = '#ffd60a';
    ctx.font = '900 16px system-ui, sans-serif';
    ctx.fillText(`COMBO ×${s.combo}`, w - 208, 128);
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

  // The mechanic, shouted at the moment it happens.
  if (s.burst > 0.45) {
    ctx.save();
    ctx.translate(w / 2, h * 0.195);
    ctx.rotate(-0.03);
    ctx.font = '900 40px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(9,25,42,0.85)';
    const shout = s.gustDir > 0 ? 'GUST FLIPPED → SLINGSHOT!' : '← GUST FLIPPED — SLINGSHOT!';
    ctx.strokeText(shout, 0, 0);
    ctx.fillStyle = '#ffd60a';
    ctx.fillText(shout, 0, 0);
    ctx.restore();
  }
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
  ctx.fillText(ui.camera === 'cockpit' ? 'C chase view · X drop parcel · P pause · M mute' : 'C cockpit · X drop parcel · P pause · M mute', 16, h - 14);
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
  drawStormCells(ctx, s, project, time);
  drawRings(ctx, s, project, time);
  drawDrops(ctx, s, project, time);
  drawMailStars(ctx, s, project, time);
  drawParcels(ctx, s, project, time);
  drawClouds(ctx, s, project);
  drawContrails(ctx, s, project);
  drawWindAndWeather(ctx, w, h, s, time);
  if (ui.camera === 'cockpit') drawCockpit(ctx, w, h, s);
  else drawPlane(ctx, w, h, s, time);
  ctx.restore();
  drawHud(ctx, w, h, s, ui);
}
