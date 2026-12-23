// Lowered kerbs at the crossings: behind each studded pad (tools/things.py) a concrete slope runs down to the road, with a
// sloping flare on either side. The sidewalk and the kerb are cut along its creases, so that every piece stays flat.
import { WALK } from './map.js';

const DEEP = 1.5, HALF = .75, FLARE = .9, LIP = .015, BACK = .55, OUT = 1; // the pad's middle lies BACK behind the kerb
/** Each edge is k: a·x + b·y ≥ c in the ramp's own measure, x back from the kerb, y along it. */
const EDGES = [[1, 0, -OUT], [0, 1, -HALF - FLARE], [0, -1, -HALF - FLARE], [-1 / DEEP, 1 / FLARE, -1 - HALF / FLARE], [-1 / DEEP, -1 / FLARE, -1 - HALF / FLARE], [-1, 0, -DEEP]], CREASES = [[0, 1, -HALF], [0, -1, -HALF], [1, 0, 0]];

/** Gives the map its ramps: how far the sidewalk is lowered at a spot, and which ramps are near. */
export function lower(map, pads) {
  const cells = new Map(), key = (i, j) => i * 10007 + j, S = 4, R = 2.4;
  for (const [px, pz, dir] of pads) {
    const c = Math.cos(dir), s = Math.sin(dir), r = { x: px, z: pz, at: (x, z) => [BACK - (x - px) * c - (z - pz) * s, (z - pz) * c - (x - px) * s] };
    for (let i = Math.floor((px - R) / S); i <= Math.floor((px + R) / S); i++) for (let j = Math.floor((pz - R) / S); j <= Math.floor((pz + R) / S); j++) { const k = key(i, j); cells.has(k) ? cells.get(k).push(r) : cells.set(k, [r]); }
  }
  map.dip = (x, z) => {
    let d = 0; const near = cells.get(key(Math.floor(x / S), Math.floor(z / S))); if (near) for (const r of near) { const [a, b] = r.at(x, z); if (a > -OUT && a < DEEP) d = Math.max(d, 1 - Math.max(0, a) / DEEP - Math.max(0, Math.abs(b) - HALF) / FLARE); }
    return d * (WALK - LIP);
  };
  map.dips = (x0, z0, x1, z1) => {
    const out = new Set(); if (!cells.size) return out; const add = l => { for (const r of l ?? []) if (r.x > x0 - R && r.x < x1 + R && r.z > z0 - R && r.z < z1 + R) out.add(r); };
    const [i0, i1, j0, j1] = [x0 / S, x1 / S, z0 / S, z1 / S].map(Math.floor); if ((i1 - i0) * (j1 - j0) > cells.size) for (const l of cells.values()) add(l); else for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) add(cells.get(key(i, j)));
    return out;
  };
}

/** Cuts a flat piece in two along an edge: what is inside it, and what is outside. */
function split(poly, r, [ka, kb, kc]) {
  const f = poly.map(([x, z]) => { const [a, b] = r.at(x, z); return ka * a + kb * b - kc; }), e = 1e-4; if (f.every(v => v > -e)) return [poly, null]; if (f.every(v => v < e)) return [null, poly];
  const inn = [], out = []; poly.forEach((p, i) => {
    const j = (i + 1) % poly.length, q = poly[j]; if (f[i] >= -e) inn.push(p); if (f[i] <= e) out.push(p);
    if (f[i] > e && f[j] < -e || f[i] < -e && f[j] > e) { const lo = f[i] < f[j], [u, v, fu, fv] = lo ? [p, q, f[i], f[j]] : [q, p, f[j], f[i]], t = fu / (fu - fv), m = [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t]; inn.push(m); out.push(m); }
  });
  return [inn, out];
}
/** Cuts a triangle round the ramps it touches, and calls out with each piece and whether it is part of a ramp. */
export function carve(map, tri, out) {
  const xs = tri.map(p => p[0]), zs = tri.map(p => p[1]); let flat = [tri]; const sloped = [];
  for (const r of map.dips(Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs))) {
    const next = []; for (const [list, was] of [[flat, 0], [sloped.splice(0), 1]]) for (const p of list) {
      let inn = p; const cut = []; for (const e of EDGES) { const [a, b] = split(inn, r, e); if (b) cut.push(b); inn = a; if (!inn) break; }
      if (!inn) { (was ? sloped : next).push(p); continue; } // it only came near
      (was ? sloped : next).push(...cut); let parts = [inn]; for (const e of CREASES) parts = parts.flatMap(q => split(q, r, e).filter(Boolean)); sloped.push(...parts);
    }
    flat = next;
  }
  for (const p of flat) out(p, false); for (const p of sloped) out(p, true);
}
/** A line with a corner added wherever it crosses a crease. */
export function creased(map, l) {
  const out = [l[0]];
  for (let i = 1; i < l.length; i++) {
    const [ax, az] = l[i - 1], [bx, bz] = l[i], ts = []; for (const r of map.dips(Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz))) { const p = r.at(ax, az), q = r.at(bx, bz); for (const [ka, kb, kc] of [...EDGES, ...CREASES]) { const f = ka * p[0] + kb * p[1] - kc, g = ka * q[0] + kb * q[1] - kc; if (f * g < 0) ts.push(f / (f - g)); } }
    for (const t of ts.sort((a, b) => a - b)) if (t > 1e-3 && t < .999) out.push([ax + (bx - ax) * t, az + (bz - az) * t]); out.push(l[i]);
  }
  return out;
}
