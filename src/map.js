// Reads the map file (made by tools/build_map.py) and answers questions about it.
export const WALK = 0.12, WATER = -3;

export async function loadMap() {
  const r = await fetch(`${import.meta.env.BASE_URL}data/kendall.json`);
  if (!r.ok) throw Error(`the map did not load (${r.status})`);
  const m = await r.json(), k = 1 / m.unit;
  const line = a => {
    const out = []; let x = 0, z = 0;
    for (let i = 0; i < a.length; i += 2) out.push([(x += a[i]) * k, (z += a[i + 1]) * k]);
    return out;
  };
  for (const kind in m.ground) m.ground[kind] = m.ground[kind].map(p => p.map(line));
  for (const n of ['kerbs', 'shores', 'decks', 'tracks', 'zebra', 'walks']) m[n] = m[n].map(line);
  m.paint = m.paint.map(([kind, l]) => ({ kind, line: line(l) }));
  for (const b of m.buildings) { b.r = b.r.map(line); if (b.g) b.g = line(b.g); b.l ??= 0; }
  m.skyline = m.skyline.map(([r, h, l]) => ({ ring: line(r), h, l }));
  m.edges = m.edges.map(([a, b, name, one, lanes, R, L, kind, l]) => ({ a, b, name: m.names[name] ?? '', one: !!one, lanes, R, L, kind, ...measure(line(l)) }));
  m.at = m.nodes.map(() => []);
  m.edges.forEach((e, i) => { m.at[e.a].push(i); m.at[e.b].push(i); });
  m.signals = m.signals.map(([edge, fwd, s, x, z, dir, phase, group, side]) => ({ edge, fwd: !!fwd, s, x, z, dir, phase, group, side }));
  m.places = m.places.map(([name, note, x, z, rx, rz, dir]) => ({ name, note, x, z, rx, rz, dir }));
  m.docks = m.docks.map(([x, z, dir, n, name]) => ({ x, z, dir, n, name: m.names[name] }));

  // What stops a bike: walls, and the edge of the water.
  const walls = new Cells(8);
  const ring = r => r.forEach((p, i) => walls.line(p, r[(i + 1) % r.length]));
  for (const b of m.buildings) if (b.l < 2.2) b.r.forEach(ring);
  for (const l of [...m.shores, ...m.decks]) for (let i = 1; i < l.length; i++) walls.line(l[i - 1], l[i]);
  m.walls = walls;
  m.ways = new Cells(24);
  for (const e of m.edges) for (let i = 1; i < e.pts.length; i++) m.ways.line(e.pts[i - 1], e.pts[i], e);

  // The road, drawn small, tells street from sidewalk; the same drawing in colour is the little map.
  const [x0, z0, x1, z1] = m.box, w = Math.ceil(x1 - x0), h = Math.ceil(z1 - z0);
  const draw = (g, kind) => {
    g.beginPath();
    for (const p of m.ground[kind]) for (const r of p) { r.forEach(([x, z], i) => g[i ? 'lineTo' : 'moveTo'](x - x0, z - z0)); g.closePath(); }
    g.fill('evenodd');
  };
  const canvas = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const g = canvas().getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; draw(g, 'road');
  const d = g.getImageData(0, 0, w, h).data, road = new Uint8Array(w * h);
  for (let i = 0; i < road.length; i++) road[i] = d[i * 4 + 3] > 127;
  m.isRoad = (x, z) => road[Math.floor(z - z0) * w + Math.floor(x - x0)] === 1;
  m.floor = (x, z) => m.isRoad(x, z) ? 0 : WALK;
  m.inside = (x, z, pad = 4) => x > x0 + pad && x < x1 - pad && z > z0 + pad && z < z1 - pad;
  const c = m.picture = canvas(), q = c.getContext('2d');
  q.fillStyle = '#d9d6cd'; q.fillRect(0, 0, w, h);
  for (const [kind, col] of [['water', '#7fa9c4'], ['grass', '#a9c08d'], ['pitch', '#8db585'], ['road', '#ffffff']]) { q.fillStyle = col; draw(q, kind); }
  q.fillStyle = '#b3aca0'; q.beginPath();
  for (const b of m.buildings) if (b.l < 2.2) for (const r of b.r) { r.forEach(([x, z], i) => q[i ? 'lineTo' : 'moveTo'](x - x0, z - z0)); q.closePath(); }
  q.fill('evenodd');

  m.nearest = (x, z, far = 90) => {
    let best = null, d = far;
    for (const s of m.ways.near(x, z, far)) {
      const [px, pz] = foot(s, x, z), e = Math.hypot(px - x, pz - z);
      if (e < d) { d = e; best = { edge: s.tag, x: px, z: pz, d: e, dir: Math.atan2(s.bz - s.az, s.bx - s.ax) }; }
    }
    return best;
  };
  return m;
}

function measure(pts) {
  const run = [0];
  for (let i = 1; i < pts.length; i++) run.push(run[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, run, len: run[run.length - 1] };
}
export { measure };

/** The place s metres along a measured line, and the way it goes there. */
export function along(e, s) {
  let i = 1;
  while (i < e.run.length - 1 && e.run[i] < s) i++;
  const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i], l = e.run[i] - e.run[i - 1] || 1, t = (s - e.run[i - 1]) / l;
  return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, dir: Math.atan2(bz - az, bx - ax) };
}
export function foot(s, x, z) {
  const dx = s.bx - s.ax, dz = s.bz - s.az, t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1)));
  return [s.ax + dx * t, s.az + dz * t];
}

/** Line pieces sorted into squares, to find the near ones quickly. */
class Cells {
  constructor(size) { this.size = size; this.map = new Map(); this.stamp = 0; }
  line([ax, az], [bx, bz], tag) {
    const s = { ax, az, bx, bz, tag, seen: 0 }, k = this.size;
    for (let i = Math.floor(Math.min(ax, bx) / k); i <= Math.floor(Math.max(ax, bx) / k); i++)
      for (let j = Math.floor(Math.min(az, bz) / k); j <= Math.floor(Math.max(az, bz) / k); j++) {
        const key = i * 100003 + j, c = this.map.get(key);
        c ? c.push(s) : this.map.set(key, [s]);
      }
  }
  near(x, z, r) {
    const out = [], k = this.size, now = ++this.stamp;
    for (let i = Math.floor((x - r) / k); i <= Math.floor((x + r) / k); i++)
      for (let j = Math.floor((z - r) / k); j <= Math.floor((z + r) / k); j++)
        for (const s of this.map.get(i * 100003 + j) ?? []) if (s.seen !== now) { s.seen = now; out.push(s); }
    return out;
  }
}

export function rng(seed) { return () => ((seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0) >>> 0) / 4294967296; }
