// GUSTPOST world data: six mail districts, seventy-two sky-rings,
// thirty-six golden mail stars, eighteen gust storm cells, twenty-four
// parcel-drop bullseyes, twelve named landmarks and one runway finale
// per route (174 units).
// Every ring flips the gust: thread it and the wind that pushed you
// sideways becomes the slingshot that throws you at the next ring.

export const DISTRICTS = [
  { id: 'coast', name: 'Saltwind Coast', sky: ['#7ec8f2', '#dff4ff'], fog: '#cfeaf7',
    ground: ['#3f9db8', '#57b6c9', '#e8d9a0', '#7fbf6a'], accent: '#ff7a59',
    origin: [0, 0], heading: 0.35, weather: 'sea breeze', cargo: 'tide charts' },
  { id: 'delta', name: 'River Delta', sky: ['#8fd0e8', '#eaf7e2'], fog: '#d8efdc',
    ground: ['#4d9e63', '#67b877', '#3e8fa8', '#a8c86a'], accent: '#ffd166',
    origin: [5200, -2600], heading: 1.15, weather: 'river mist', cargo: 'seed packets' },
  { id: 'pine', name: 'Pine Ridge', sky: ['#6fb3e0', '#e6f0ff'], fog: '#cfdff0',
    ground: ['#2e6b4f', '#3d8560', '#7a8b6f', '#5b7a52'], accent: '#ffb703',
    origin: [-5400, -1800], heading: -0.7, weather: 'ridge lift', cargo: 'ranger letters' },
  { id: 'mesa', name: 'Desert Mesa', sky: ['#f2b879', '#ffe8c8'], fog: '#f7ddba',
    ground: ['#d99a5b', '#c97e46', '#e8bd82', '#b4653a'], accent: '#2ec4b6',
    origin: [4200, 4800], heading: 2.4, weather: 'dust thermals', cargo: 'well parts' },
  { id: 'city', name: 'Lantern City', sky: ['#5a6fb8', '#f2c48d'], fog: '#c9b8d8',
    ground: ['#5b6478', '#6e7890', '#8a7f9e', '#4c5a6e'], accent: '#ffe066',
    origin: [-4600, 4600], heading: -2.2, weather: 'rooftop gusts', cargo: 'night post' },
  { id: 'snow', name: 'Snowfield', sky: ['#a8cdea', '#ffffff'], fog: '#e8f2fa',
    ground: ['#eef4fa', '#dcebf6', '#bcd6ea', '#ffffff'], accent: '#ef476f',
    origin: [0, 9200], heading: 3.0, weather: 'snow squalls', cargo: 'medicine' },
];

export const LANDMARKS = [
  'striped lighthouse', 'suspension bridge', 'waterwheel mill', 'clock tower',
  'red barn silo', 'stone arch', 'windmill row', 'harbour crane',
  'observatory dome', 'hot-air balloon', 'rail viaduct', 'ice chapel',
];

export const RINGS_PER_ROUTE = 12;
export const STARS_PER_ROUTE = 6;
export const STORMS_PER_ROUTE = 3;
export const DROPS_PER_ROUTE = 4;
export const TOTAL_RINGS = DISTRICTS.length * RINGS_PER_ROUTE;
export const TOTAL_STARS = DISTRICTS.length * STARS_PER_ROUTE;
export const TOTAL_STORMS = DISTRICTS.length * STORMS_PER_ROUTE;
export const TOTAL_DROPS = DISTRICTS.length * DROPS_PER_ROUTE;
export const TOTAL_CONTENT = TOTAL_RINGS + TOTAL_STARS + TOTAL_STORMS
  + TOTAL_DROPS + DISTRICTS.length + LANDMARKS.length + DISTRICTS.length;

// Small deterministic hash so every pilot flies the same honest route.
export function hashNoise(a, b) {
  let h = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return h - Math.floor(h);
}

export function terrainHeight(districtIndex, x, z) {
  const d = DISTRICTS[districtIndex];
  const lx = x - d.origin[0];
  const lz = z - d.origin[1];
  const rolling = Math.sin(lx * 0.0016) * Math.cos(lz * 0.0013) * 46;
  const detail = Math.sin(lx * 0.006 + lz * 0.004) * 13;
  if (d.id === 'coast') return Math.max(-6, rolling * 0.55 + detail + lx * 0.012);
  if (d.id === 'delta') return Math.max(0, rolling * 0.35 + detail * 0.6);
  if (d.id === 'pine') return 90 + Math.abs(rolling) * 2.1 + detail * 1.6;
  if (d.id === 'mesa') return 55 + Math.floor(Math.max(0, rolling + 40) / 34) * 34;
  if (d.id === 'city') return 8 + detail * 0.25;
  return 40 + Math.abs(rolling) * 1.15 + detail;
}

// Build one route: 12 rings curving over the district, then the runway.
// Ring altitudes and lateral offsets vary so throttle and bank both matter.
export function buildRoute(districtIndex) {
  const d = DISTRICTS[districtIndex];
  const rings = [];
  let x = d.origin[0];
  let z = d.origin[1];
  let heading = d.heading;
  for (let i = 0; i < RINGS_PER_ROUTE; i++) {
    const leg = 620 + hashNoise(districtIndex * 31, i * 7) * 260;
    heading += (hashNoise(i * 13, districtIndex * 17) - 0.5) * 0.62;
    x += Math.sin(heading) * leg;
    z += Math.cos(heading) * leg;
    const base = terrainHeight(districtIndex, x, z);
    const y = base + 150 + hashNoise(i * 3, districtIndex) * 150;
    rings.push({
      index: i, x, y, z, heading,
      radius: 58 - Math.min(18, i * 1.4),
      gust: i % 2 === 0 ? 1 : -1,
      landmark: LANDMARKS[(districtIndex * 2 + i) % LANDMARKS.length],
      done: false,
    });
  }
  // Six golden mail stars per route, hung off the racing line between
  // alternate rings: grabbing one is a deliberate detour for points,
  // fuel and a combo shield, so the fast line and the rich line differ.
  const stars = [];
  for (let i = 0; i < STARS_PER_ROUTE; i++) {
    const a = rings[i * 2];
    const b = rings[i * 2 + 1];
    const side = i % 2 === 0 ? 1 : -1;
    stars.push({
      index: i,
      x: (a.x + b.x) / 2 + Math.cos(a.heading) * 118 * side,
      y: (a.y + b.y) / 2 + 36,
      z: (a.z + b.z) / 2 - Math.sin(a.heading) * 118 * side,
      radius: 46,
      taken: false,
    });
  }
  // Three gust storm cells per route: dark spinning columns parked
  // beside later rings. Clip one and it shoves you hard sideways and
  // rattles the hull; ride its edge clean and it still reads as danger.
  const storms = [];
  for (let i = 0; i < STORMS_PER_ROUTE; i++) {
    const ring = rings[3 + i * 3];
    const side = i % 2 === 0 ? -1 : 1;
    const x = ring.x + Math.cos(ring.heading) * 370 * side;
    const z = ring.z - Math.sin(ring.heading) * 370 * side;
    storms.push({
      index: i, x, z,
      y: terrainHeight(districtIndex, x, z),
      top: ring.y + 170,
      radius: 100,
      spin: side,
      hit: false,
    });
  }
  // Four parcel-drop bullseyes per route, on the ground beside rings
  // 2, 5, 8 and 11: press X overhead, the parcel parachutes down and
  // drifts with the gust, so the flip you just took decides the drop.
  const drops = [];
  const hamlets = ['Postbox Hollow', 'Stamp Ford', 'Parcel Pier', 'Letter Lane'];
  for (let i = 0; i < DROPS_PER_ROUTE; i++) {
    const ring = rings[1 + i * 3];
    const side = i % 2 === 0 ? 1 : -1;
    const x = ring.x + Math.cos(ring.heading) * 60 * side;
    const z = ring.z - Math.sin(ring.heading) * 60 * side;
    drops.push({
      index: i, x, z,
      y: terrainHeight(districtIndex, x, z),
      radius: 150,
      name: hamlets[i],
      done: false,
    });
  }
  const runway = {
    x: x + Math.sin(heading) * 1950,
    z: z + Math.cos(heading) * 1950,
    heading,
    length: 860,
    width: 88,
  };
  runway.y = 0;
  for (let along = -runway.length / 2; along <= runway.length / 2; along += 60) {
    const sx = runway.x + Math.sin(heading) * along;
    const sz = runway.z + Math.cos(heading) * along;
    runway.y = Math.max(runway.y, terrainHeight(districtIndex, sx, sz) + 4);
  }
  const start = {
    x: d.origin[0] - Math.sin(d.heading) * 500,
    z: d.origin[1] - Math.cos(d.heading) * 500,
    y: terrainHeight(districtIndex, d.origin[0], d.origin[1]) + 300,
    heading: d.heading,
  };
  return { district: d, districtIndex, rings, stars, storms, drops, runway, start };
}

export function districtAt(x, z) {
  let best = 0;
  let bestDist = Infinity;
  DISTRICTS.forEach((d, i) => {
    const dist = (x - d.origin[0]) ** 2 + (z - d.origin[1]) ** 2;
    if (dist < bestDist) { bestDist = dist; best = i; }
  });
  return best;
}
