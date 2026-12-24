// Reads the map file (made by tools/build_map.py) and answers questions about it.
import { lower } from './ramps.js';
export const WALK = 0.12, WATER = -3;

/** pads will say where the kerb is lowered. */
export async function loadMap(pads) {
  const r = await fetch(`${import.meta.env.BASE_URL}data/kendall.json`);
  if (!r.ok) throw Error(`the map did not load (${r.status})`);
  const m = await r.json(), k = 1 / m.unit;
  const line = a => {
    const out = []; let x = 0, z = 0;
    for (let i = 0; i < a.length; i += 2) out.push([(x += a[i]) * k, (z += a[i + 1]) * k]);
    return out;
  };
  for (const kind in m.ground) m.ground[kind] = m.ground[kind].map(p => p.map(line));
  for (const n of ['kerbs', 'shores', 'decks', 'rails', 'red', 'green', 'freight', 'zebra']) m[n] = m[n].map(line);
  m.paint = m.paint.map(([kind, l, up]) => ({ kind, line: line(l), up }));
  m.walks = m.walks.map(([l, up]) => ({ line: line(l), up }));
  m.holes = m.holes.map(p => p.map(line));
  m.ramps = m.ramps.map(r => ({ ...r, ...measure(line(r.line)) }));
  m.strips = m.strips.map((t, i) => {
    for (const k in t.kinds) t.kinds[k] = t.kinds[k].map(p => p.map(line));
    return { ...t, id: i + 1, ...measure(line(t.line)), whole: t.whole.map(p => p.map(line)), lid: t.lid.map(p => p.map(line)), kerbs: t.kerbs.map(line), fence: t.fence.map(line) };
  });
  for (const b of m.buildings) { b.r = b.r.map(line); if (b.g) b.g = line(b.g); b.l ??= 0; if (b.f || b.q || b.p) b.f = faces(b); }
  m.skyline = m.skyline.map(([r, h, l]) => ({ ring: line(r), h, l }));
  m.edges = m.edges.map(([a, b, name, one, lanes, R, L, kind, l, up]) => ({ a, b, up, name: m.names[name] ?? '', one: !!one, lanes, R, L, kind, ...measure(line(l)) }));
  m.at = m.nodes.map(() => []);
  m.edges.forEach((e, i) => { m.at[e.a].push(i); m.at[e.b].push(i); });
  m.signals = m.signals.map(([edge, fwd, s, x, z, dir, phase, group, side]) => ({ edge, fwd: !!fwd, s, x, z, dir, phase, group, side }));
  m.places = m.places.map(([name, note, x, z, rx, rz, dir]) => ({ name, note, x, z, rx, rz, dir }));
  m.docks = m.docks.map(([x, z, dir, n, name]) => ({ x, z, dir, n, name: m.names[name] }));

  // What stops a bike: walls, and the edge of the water.
  const walls = new Cells(8);
  for (const b of m.buildings) if (b.l < 2.2 && b.x !== 2) for (const r of b.r) r.forEach((p, i) => walls.line(p, r[(i + 1) % r.length], null, b.l - 9, b.h));
  for (const l of [...m.rails, ...m.decks]) for (let i = 1; i < l.length; i++) walls.line(l[i - 1], l[i], null, -9, 1.3);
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
  lower(m, await pads); levels(m, canvas, x0, z0, w, h, road);
  m.inside = (x, z, pad = 4) => x > x0 + pad && x < x1 - pad && z > z0 + pad && z < z1 - pad;
  const c = m.picture = canvas(), q = c.getContext('2d');
  q.fillStyle = '#d9d6cd'; q.fillRect(0, 0, w, h);
  // Bridges are not part of the ground: cuttings go in before the streets that cross them, decks after.
  const strips = over => { for (const [kind, col] of [['concrete', '#d9d6cd'], ['bed', '#b3aca0'], ['road', '#ffffff']]) for (const t of m.strips) if (!!t.flat === over && t.kinds[kind]) { q.fillStyle = col; q.beginPath(); for (const p of t.kinds[kind]) for (const r of p) { r.forEach(([x, z], i) => q[i ? 'lineTo' : 'moveTo'](x - x0, z - z0)); q.closePath(); } q.fill('evenodd'); } };
  for (const [kind, col] of [['water', '#7fa9c4'], ['gravel', '#b3aca0'], ['grass', '#a9c08d'], ['pitch', '#8db585']]) { q.fillStyle = col; draw(q, kind); }
  strips(false); q.fillStyle = '#ffffff'; draw(q, 'road'); strips(true);
  q.fillStyle = '#b3aca0'; q.beginPath();
  for (const b of m.buildings) if (b.l < 2.2 && b.x !== 2) for (const r of b.r) { r.forEach(([x, z], i) => q[i ? 'lineTo' : 'moveTo'](x - x0, z - z0)); q.closePath(); }
  q.fill('evenodd');

  // With a height, only the streets at that height.
  m.nearest = (x, z, far = 90, y) => {
    let best = null, d = far;
    for (const s of m.ways.near(x, z, far)) {
      const [px, pz] = foot(s, x, z), e = Math.hypot(px - x, pz - z);
      if (e < d && (y === undefined || Math.abs(m.base(px, pz, s.tag.up) - y) < 2.5)) { d = e; best = { edge: s.tag, x: px, z: pz, d: e, dir: Math.atan2(s.bz - s.az, s.bx - s.ax) }; }
    }
    return best;
  };
  return m;
}

/** A surveyed building's faces, [is it a wall, ring, holes...]: some from a list of corners, level roofs, and upright rectangles
    that each begin where the last one ended. */
function faces(b) {
  const all = solid(b.v ?? []), q = b.q ?? []; let n = 0;
  const line = a => { const l = []; let x = 0, z = 0; for (let i = 0; i < a.length; i += 2) l.push([(x += a[i]) / 20, (z += a[i + 1]) / 20]); return l; };
  const out = (b.f ?? []).map(([wall, ...rs]) => [wall, ...rs.map(r => r.map(k => all[k ? n - k : n++]))]);
  for (const [y, ...rs] of b.p ?? []) out.push([0, ...rs.map(r => line(r).map(([x, z]) => [x, y / 10, z]))]);
  for (let i = 0, x = 0, z = 0, lo = 0, hi = 0; i < q.length; i += 6) {
    const X = x + q[i], Z = z + q[i + 1]; x = X + q[i + 2]; z = Z + q[i + 3]; lo += q[i + 4]; hi += q[i + 5];
    out.push([1, [[X / 20, lo / 10, Z / 20], [x / 20, lo / 10, z / 20], [x / 20, hi / 10, z / 20], [X / 20, hi / 10, Z / 20]]]);
  }
  delete b.p; delete b.q; delete b.v; return out;
}
/** A ring in space, from whole numbers. */
function solid(a) { const out = []; let x = 0, y = 0, z = 0; for (let i = 0; i < a.length; i += 3) out.push([(x += a[i]) / 20, (y += a[i + 1]) / 20, (z += a[i + 2]) / 20]); return out; }
/** How high a smooth run of heights is, s metres along. */
function height([from, step, ys], s) { const k = Math.max(0, Math.min(ys.length - 1.001, (s - from) / step)), i = Math.floor(k); return ys[i] + (ys[i + 1] - ys[i]) * (k - i); }
/** Where the point is beside a measured line: how far along (also past its ends), and how far off. */
export function beside(e, x, z) {
  let best = 1e9, s = 0, off = 0;
  for (let i = 1; i < e.pts.length; i++) {
    const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i], l = e.run[i] - e.run[i - 1] || 1, ux = (bx - ax) / l, uz = (bz - az) / l, t = (x - ax) * ux + (z - az) * uz, c = Math.max(0, Math.min(l, t)), d = Math.hypot(x - ax - ux * c, z - az - uz * c);
    if (d < best) { best = d; s = e.run[i - 1] + (i === 1 && t < 0 || i === e.pts.length - 1 && t > l ? t : c); off = (x - ax) * -uz + (z - az) * ux; }
  }
  return { s, off };
}

/** Bridges lie over the ground and underpasses below it, so a place can have more than one height. */
function levels(m, canvas, x0, z0, w, h, road) {
  const g = canvas().getContext('2d', { willReadFrequently: true });
  const area = ps => { g.beginPath(); for (const p of ps) for (const r of p) { r.forEach(([x, z], i) => g[i ? 'lineTo' : 'moveTo'](x - x0, z - z0)); g.closePath(); } };
  for (const t of m.strips) { area(t.whole); g.fillStyle = g.strokeStyle = `rgb(${t.id * 20},0,0)`; g.lineWidth = 1.6; g.stroke(); g.fill('evenodd'); if (t.kinds.road) { area(t.kinds.road); g.fillStyle = `rgb(${t.id * 20},255,0)`; g.fill('evenodd'); } }
  const a = g.getImageData(0, 0, w, h).data, id = new Uint8Array(w * h), deck = new Uint8Array(w * h), hole = new Uint8Array(w * h);
  g.clearRect(0, 0, w, h); area(m.holes); g.fillStyle = '#fff'; g.fill('evenodd'); g.globalCompositeOperation = 'destination-out'; g.lineWidth = 1.6; g.stroke();
  const b = g.getImageData(0, 0, w, h).data;
  for (let i = 0; i < id.length; i++) { if (a[i * 4 + 3] > 127) { id[i] = Math.round(a[i * 4] / 20); deck[i] = a[i * 4 + 1] > 127; } hole[i] = b[i * 4 + 3] > 127; }
  const cell = (x, z) => Math.max(0, Math.min(h - 1, Math.floor(z - z0))) * w + Math.max(0, Math.min(w - 1, Math.floor(x - x0)));

  for (const r of m.ramps) { const xs = r.pts.map(p => p[0]), zs = r.pts.map(p => p[1]), k = r.half + r.fall; r.box = [Math.min(...xs) - k, Math.min(...zs) - k, Math.max(...xs) + k, Math.max(...zs) + k]; }
  const near = (r, x, z) => x > r.box[0] && z > r.box[1] && x < r.box[2] && z < r.box[3];
  /** How far the ground itself is raised, on the way up to a bridge. */
  m.rise = (x, z) => {
    let y = 0;
    for (const r of m.ramps) if (near(r, x, z)) { const { s, off } = beside(r, x, z), over = Math.max(0, -s, s - r.len), k = Math.max(0, 1 - (Math.max(0, Math.abs(off) - r.half) + over * 4) / r.fall); y = Math.max(y, Math.max(0, height(r.prof, s)) * k * k * (3 - 2 * k)); }
    return y;
  };
  m.strip = (x, z) => m.strips[id[cell(x, z)] - 1];
  m.stripY = (t, x, z) => height(t.prof, beside(t, x, z).s) + (t.look === 'foot' ? m.rise(x, z) : 0);
  m.hilly = (x, z) => id[cell(x, z)] > 0 || m.ramps.some(r => near(r, x, z));
  /** Truly under a bridge, to the centimetre, not just in a square of the grid that one touches. */
  m.under = (x, z) => { const t = m.strip(x, z); if (!t?.flat) return false; let c = false; for (const p of t.whole) for (const r of p) for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > z) !== (r[j][1] > z) && x < (r[j][0] - r[i][0]) * (z - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
  m.lowly = (x, z) => m.under(x, z) ? 0 : m.rise(x, z);
  /** The height of the surface: up is 1 for the highest here, −1 for the lowest, 0 for the ground. Without kerbs. */
  m.base = (x, z, up = 0) => {
    const c = cell(x, z), t = m.strips[id[c] - 1]; if (!t) return m.rise(x, z);
    if (hole[c]) return m.stripY(t, x, z); const y = t.flat ? 0 : m.rise(x, z); if (!up || (t.shut && up > 0)) return y;
    return up > 0 ? Math.max(y, m.stripY(t, x, z)) : Math.min(y, m.stripY(t, x, z));
  };
  m.paved = (x, z, up = 0) => { const c = cell(x, z); return id[c] && (hole[c] || up && Math.abs(m.base(x, z, up) - m.base(x, z)) > .3) ? deck[c] === 1 : road[c] === 1; };
  m.isRoad = (x, z) => m.paved(x, z);
  m.level = (x, z, up = 0) => m.base(x, z, up) + (m.paved(x, z, up) ? 0 : WALK - m.dip(x, z));
  /** What a wheel at height y stands on here, or falls to. */
  m.floor = (x, z, y = 0) => {
    const c = cell(x, z), t = m.strips[id[c] - 1], g = (t?.flat ? 0 : m.rise(x, z)) + (road[c] ? 0 : WALK - m.dip(x, z)); if (!t || t.shut) return g;
    const s = m.stripY(t, x, z) + (deck[c] ? 0 : WALK); if (hole[c]) return s;
    const hi = Math.max(g, s), lo = Math.min(g, s); return hi <= y + .7 ? hi : lo;
  };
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
  line([ax, az], [bx, bz], tag, y0 = -99, y1 = 99) {
    const s = { ax, az, bx, bz, tag, y0, y1, seen: 0 }, k = this.size;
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
