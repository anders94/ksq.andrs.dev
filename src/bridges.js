// Bridges, viaducts and underpasses: their surfaces, sides and supports, and the trains that use them.
import * as THREE from 'three';
import { WALK, WATER, along, beside, measure } from './map.js';
import { GROUND, Heap, fence, finer, flat, squares, tess, wall } from './city.js';
import { box, merge, tube, ball } from './shapes.js';
import { Stations } from './stations.js';
import { LINES, board, carriage, trainPaint } from './trains.js';

const STONE = 0xa9a294, STEEL = 0x5d6a63, CONCRETE = 0x9a978f, DARK = 0x33393b, STAND = 24; // seconds at a platform

export class Bridges {
  constructor(map, scene, groundMat) {
    this.map = map; this.posts = []; this.group = new THREE.Group(); scene.add(this.group); this.solid = []; // pieces, merged at the end
    this.top = new Heap(['kind', 1]); this.side = new Heap(); this.rail = new Heap();
    this.river = map.ground.water.map(p => p[0]);
    for (const t of map.strips) { this.surface(t); this.sides(t); this[{ longfellow: 'longfellow', girder: 'girders', viaduct: 'columns', foot: 'columns' }[t.look]]?.(t); }
    this.runs = []; this.trains(map.red, 'red'); this.trains(map.green, 'green'); this.track(map.freight); // before the pieces are put together: they add their rails
    const top = this.top.mesh(groundMat), rough = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .9, side: THREE.DoubleSide }), side = this.side.mesh(rough), rail = this.rail.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55, metalness: .4, side: THREE.DoubleSide }));
    this.plain = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .75, metalness: .05 });
const [red, red2, green, green2] = this.runs, places = []; if (red2) places.push({ run: red, from: 872, to: 1000, name: 'Charles/MGH', line: 'red' }, { run: red2, from: 872, to: 1000, name: 'Charles/MGH', line: 'red' }); if (green2) places.push({ run: green, from: 98, to: 206, name: 'Lechmere', line: 'green' }, { run: green2, from: 80, to: 188, name: 'Lechmere', line: 'green' });
    this.stations = new Stations(this, scene, places);
    const body = new THREE.Mesh(merge(this.solid), this.plain);
    for (const m of [top, side, rail, body]) { m.castShadow = m.receiveShadow = true; this.group.add(m.geometry.index ? squares(m) : m); }
  }
  wet(x, z) { return this.river.some(r => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > z) !== (r[j][1] > z) && x < (r[j][0] - r[i][0]) * (z - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; }); }
  inside(t, x, z) { let c = false; for (const p of t.whole) for (const r of p) for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > z) !== (r[j][1] > z) && x < (r[j][0] - r[i][0]) * (z - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; }

  surface(t) {
    const { map, top, side } = this, c = new THREE.Color(), under = new THREE.Color(0x4d4c49), all = () => true, y = (x, z) => map.stripY(t, x, z);
    for (const k in t.kinds) {
      const [kind, hex] = GROUND[k], h = k === 'road' ? 0 : k === 'bed' ? .03 : WALK; c.set(hex);
      for (const p of t.kinds[k]) { const { pts, tri } = flat(p); tess(pts, tri, all, (...abc) => top.i.push(...abc.map(([x, z]) => top.v(x, y(x, z) + h, z, 0, 1, 0, c, [kind])))); }
    }
    for (const l of t.kerbs) wall(side, l, 0, WALK, new THREE.Color(0x9b9a97), y);
    for (const l of t.fence) { fence(this.rail, l, new THREE.Color(DARK), (x, z) => y(x, z) - .05); for (const [a, b] of pairs(finer(l, 12))) map.walls.line(a, b, null, y(...a) - 1.5, y(...a) + 1.4); }
    if (t.look !== 'cut') for (const p of t.whole) { const { pts, tri } = flat(p); tess(pts, tri, all, (...abc) => side.i.push(...abc.reverse().map(([x, z]) => side.v(x, y(x, z) - .85, z, 0, -1, 0, under)))); }
    // Where a street crosses over an underpass.
    for (const p of t.lid) {
      const { pts, tri } = flat(p), at = side.count; for (const [x, z] of pts) side.v(x, -.9, z, 0, -1, 0, under); for (const q of tri) side.i.push(at + q[2], at + q[1], at + q[0]);
      for (const r of p) for (const [a, b] of pairs([...r, r[0]])) {
        const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, mx = (a[0] + b[0]) / 2 + (b[1] - a[1]) / d * .5, mz = (a[1] + b[1]) / 2 - (b[0] - a[0]) / d * .5; if (!this.inside(t, mx, mz)) continue;
        wall(side, [a, b], -.95, WALK, new THREE.Color(CONCRETE)); fence(this.rail, [a, b], new THREE.Color(DARK)); map.walls.line(a, b, null, -.9, 1.3);
      }
    }
  }

  sides(t) {
    const { map, side } = this, c = new THREE.Color(t.look === 'longfellow' ? STONE : t.look === 'foot' ? 0xb9bcbc : CONCRETE), steel = new THREE.Color(t.look === 'longfellow' ? STEEL : t.look === 'foot' ? 0xb9bcbc : CONCRETE), rail = new THREE.Color(t.look === 'foot' ? 0x8a9092 : DARK);
    const deep = t.look === 'girder' ? 1.7 : t.look === 'foot' ? .5 : .95, solid = s => t.solid.some(([a, b]) => s >= a && s <= b), [bx0, bz0, bx1, bz1] = map.box;
    for (const p of t.whole) for (const r of p) for (const [a, b] of pairs(finer([...r, r[0]], 4))) {
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]); if (d < .02) continue; const nx = (b[1] - a[1]) / d, nz = -(b[0] - a[0]) / d, mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      if (mx < bx0 + 1 || mz < bz0 + 1 || mx > bx1 - 1 || mz > bz1 - 1) continue;
      const ox = mx + nx * 2.2, oz = mz + nz * 2.2, y = map.stripY(t, mx, mz), other = map.strip(ox, oz), g = other?.flat ? 0 : map.rise(ox, oz), Y = (x, z) => map.stripY(t, x, z);
      if (Math.abs(y - g) < .45 && !t.shut && !other) { side_(side, a, b, (x, z) => Math.min(Y(x, z), map.rise(x, z)) - .4, (x, z) => y > g ? Y(x, z) : map.rise(x, z) + WALK, c); continue; }
      if (Math.abs(y - g) < .45 || (other && other !== t && Math.abs(map.stripY(other, ox, oz) - y) < .8)) { if (!t.shut || t.look === 'viaduct') continue; }
      if (y > g) {
        const s = beside(t, mx, mz).s, wet = this.wet(ox, oz); if (solid(s)) { side_(side, a, b, () => (wet ? WATER : g) - 1, (x, z) => Y(x, z) + WALK, c); map.walls.line(a, b, null, -4, y - .3); } else wall(side, [a, b], -deep, WALK, steel, Y);
        if (t.shut) wall(side, [a, b], WALK, .8, c, Y); else { fence(this.rail, [a, b], rail, Y); map.walls.line(a, b, null, y - 1.2, y + 1.4); }
      } else {
        const G = (x, z) => other?.flat ? 0 : map.rise(x + nx * .5, z + nz * .5);
        if (t.lid.some(p => within(p[0], mx - nx * .8, mz - nz * .8))) { side_(side, a, b, (x, z) => Y(x, z) - .3, () => -.8, c); map.walls.line(a, b, null, y - 1.5, -.5); continue; } // a street goes over here
        side_(side, a, b, (x, z) => Y(x, z) - .3, (x, z) => G(x, z) + WALK, c); fence(this.rail, [a, b], rail, G); map.walls.line(a, b, null, y - 1.5, g + 1.4);
      }
    }
    // The face where solid ground ends and the bridge springs free.
    for (const [, s] of t.solid) if (s < t.len - 1) { const l = this.across(t, s); if (l) { side_(side, l[0], l[1], () => WATER - 1, (x, z) => map.stripY(t, x, z) - .5, c); map.walls.line(l[0], l[1], null, -4, map.stripY(t, ...l[0]) - .5); } }
  }
  /** From one side of the strip to the other, s metres along. */
  across(t, s) {
    const p = along(t, s), nx = -Math.sin(p.dir), nz = Math.cos(p.dir); let lo, hi;
    for (let o = -45; o <= 45; o += .25) if (this.inside(t, p.x + nx * o, p.z + nz * o)) { lo ??= o; hi = o; }
    return lo === undefined ? null : Object.assign([[p.x + nx * lo, p.z + nz * lo], [p.x + nx * hi, p.z + nz * hi]], { p, nx, nz, lo, hi });
  }
  /** A model turned to lie along the strip. */
  put(g, x, y, z, dir) { this.solid.push(g.rotateY(-dir).translate(x, y, z)); }

  /** Steel arches between granite piers, with the salt and pepper towers on the two in the middle. */
  longfellow(t) {
    const wet = []; for (let s = 0; s < t.len; s += 2) { const p = along(t, s); if (this.wet(p.x, p.z)) wet.push(s); }
    const a = Math.max(wet[0], t.solid[0][1] + 48), b = wet[wet.length - 1], m0 = beside(t, 851, 99).s, m1 = beside(t, 924, 107).s, at = [];
    // The two middle piers stand where they do; five spans fall away on either side, each a little shorter than the last.
    const share = [31, 35, 40, 45, 51], sum = share.reduce((x, y) => x + y); let q = a; for (const w of share) { at.push(q); q += w / sum * (m0 - a); } at.push(m0, m1); q = m1; for (const w of [...share].reverse()) at.push(q += w / sum * (b - m1));
    const steel = new THREE.Color(STEEL), H = s => { const p = along(t, s); return this.map.stripY(t, p.x, p.z); };
    at.forEach((s, i) => {
      const e = this.across(t, s); if (!e) return; const { p, nx, nz, lo, hi } = e, main = i === 5 || i === 6, thick = main ? 7.5 : 4, h = H(s), mid = (lo + hi) / 2, w = hi - lo, cx = p.x + nx * mid, cz = p.z + nz * mid;
      this.put(merge([box(thick, h - .9 - WATER + 1, w + .6, 0, (h - .9 + WATER - 1) / 2, 0, STONE), box(thick + 1, 3.2, w + 2, 0, WATER + .4, 0, 0x8f897c), ...[-1, 1].map(k => tube([0, WATER - 1, k * (w / 2 + .3)], [0, h - 1.4, k * (w / 2 + .3)], thick / 2, STONE, thick / 2 - .25, 14))]), cx, 0, cz, p.dir);
      if (main) for (const k of [-1, 1]) { const o = k > 0 ? hi + 3 : lo - 3; this.put(tower(h), p.x + nx * o, 0, p.z + nz * o, p.dir); }
    });
    for (let i = 1; i < at.length; i++) {
      const s0 = at[i - 1] + (i === 6 || i === 7 ? 3.7 : 2), s1 = at[i] - (i === 5 || i === 6 ? 3.7 : 2), n = Math.max(8, Math.round((s1 - s0) / 3)), base = WATER + 1.7, crown = Math.min(H(s0), H(s1)) - 1.9, rib = k => base + (crown - base) * (1 - (2 * k - 1) ** 2);
      const e = this.across(t, (s0 + s1) / 2); if (!e) continue;
      for (let r = 0; r < 7; r++) {
        const o = e.lo + .35 + (e.hi - e.lo - .7) * r / 6, P = k => { const q = along(t, s0 + (s1 - s0) * k); return [q.x - Math.sin(q.dir) * o, q.z + Math.cos(q.dir) * o]; };
        for (let k = 0; k < n; k++) {
          const u = k / n, v = (k + 1) / n, A = P(u), B = P(v), ya = rib(u), yb = rib(v), edge = r === 0 || r === 6;
          for (const w of [-.18, .18]) { const nx = -(B[1] - A[1]), nz = B[0] - A[0], l = Math.hypot(nx, nz); slab(this.side, [A[0] + nx / l * w, A[1] + nz / l * w], [B[0] + nx / l * w, B[1] + nz / l * w], ya, ya + .75, yb, yb + .75, steel); }
          slab2(this.side, A, B, ya, yb, .3, steel); if (k && edge) this.solid.push(tube([A[0], ya + .5, A[1]], [A[0], H(s0 + (s1 - s0) * u) - .8, A[1]], .13, STEEL, .13, 6));
        }
      }
    }
  }
  girders(t) {
    for (let s = (t.solid[0]?.[1] ?? 0) + 24; s < t.len; s += 27) {
      const e = this.across(t, s); if (!e || Math.abs(e.p.z) > 990 && this.map.box[3] < e.p.z) continue; const { p, nx, nz, lo, hi } = e, h = this.map.stripY(t, p.x, p.z), w = hi - lo - 1.6, mid = (lo + hi) / 2, x = p.x + nx * mid, z = p.z + nz * mid, wet = this.wet(x, z), foot = wet ? WATER - 1 : -.5;
      if (wet) { this.put(merge([box(1.8, h - 1.7 - foot, w, 0, (h - 1.7 + foot) / 2, 0, STONE), box(2.6, 1.2, w + 1.6, 0, WATER + .1, 0, 0x8f897c)]), x, 0, z, p.dir); continue; }
      const posts = []; for (let o = lo + 2; o <= hi - 1.9; o += (hi - lo - 4) / 3) posts.push(o); if (posts.some(o => this.map.paved(p.x + nx * o, p.z + nz * o))) continue;
      this.put(box(1.4, 1, w, 0, h - 2.1, 0, CONCRETE), x, 0, z, p.dir); for (const o of posts) this.post(p.x + nx * o, p.z + nz * o, foot, h - 2.4, .5);
    }
  }
  columns(t) {
    const foot = t.look === 'foot', gap = foot ? 13 : 17;
    for (let s = (t.solid[0]?.[1] ?? 0) + 6; s < t.len - 4; s += gap) {
      const e = this.across(t, s); if (!e) continue; const { p, nx, nz, lo, hi } = e, mid = (lo + hi) / 2, x = p.x + nx * mid, z = p.z + nz * mid, h = this.map.stripY(t, x, z), g = this.wet(x, z) ? WATER - 1 : this.map.rise(x, z) - .3; if (h - g < 3) continue;
      const posts = foot ? [mid] : [lo + 1.4, hi - 1.4]; if (posts.some(o => this.map.paved(p.x + nx * o, p.z + nz * o) || this.map.walls.near(p.x + nx * o, p.z + nz * o, .8).some(w => w.y1 < 90 && w.y0 < 1 && w.y1 > 1))) continue;
      this.put(foot ? box(.5, .4, 2.6, 0, h - .65, 0, 0xb9bcbc) : box(1.5, .9, hi - lo - .8, 0, h - 1.35, 0, CONCRETE), x, 0, z, p.dir); for (const o of posts) this.post(p.x + nx * o, p.z + nz * o, g, h - (foot ? .8 : 1.7), foot ? .28 : .62, foot ? 0xb9bcbc : CONCRETE);
    }
  }
  post(x, z, y0, y1, r, c = CONCRETE) { this.solid.push(tube([x, y0, z], [x, y1, z], r, c, r, 12)); this.posts.push({ x, z, y: 0, r }); }

  // ---------------------------------------------------------------- trains
  railY(x, z) { const t = this.map.strip(x, z); return t && (t.shut || t.look === 'longfellow') ? this.map.stripY(t, x, z) : null; }
  trains(lines, name) {
    const { long, count, speed } = LINES[name], cab = carriage(name, true), plain = carriage(name, false);
    const steel = new THREE.Color(0x8a8580);
    lines.forEach((pts, i) => {
      const l = measure(pts), f = []; for (let s = 0; s <= l.len; s += 5) { const p = along(l, s), y = this.railY(p.x, p.z); f.push(y === null ? null : [p, y]); }
      for (const o of [-.75, .75]) for (let k = 1; k < f.length; k++) { if (!f[k] || !f[k - 1]) continue; const q = ([p]) => [p.x - Math.sin(p.dir) * o, p.z + Math.cos(p.dir) * o]; slab2(this.rail, q(f[k - 1]), q(f[k]), f[k - 1][1] + .16, f[k][1] + .16, .05, steel); }
      const back = i % 2 === 1, paints = [trainPaint(name, 1, true), trainPaint(name, 0, false), trainPaint(name, -1, true)]; // doors open on the outer side
      const cars = Array.from({ length: count }, (_, k) => { const end = k === 0 ? 0 : k === count - 1 ? 2 : 1, m = new THREE.Mesh(end === 1 ? plain : cab, paints[end]); m.rotation.order = 'YZX'; m.castShadow = m.receiveShadow = true; m.userData.turned = (i % 2 === 1) !== (end === 2); if (!end) { const [a, b] = [pts[0], pts.at(-1)]; m.add(board(name, (b[0] < a[0]) !== (i % 2 === 1))); } this.group.add(m); return m; }); this.runs.push({ l, cars, paints, long: long + .6, speed, every: LINES[name].every, first: LINES[name].from, at: (20 + i * 45) * speed % (l.len * .8), v: speed, hold: 0, open: 0, visit: 0, doors: [], back });
    });
  }
  /** The freight track along Vassar Street: rails and ties on gravel. Few trains ever use it. */
  track(lines) {
    const steel = new THREE.Color(0x7a5f4e), wood = new THREE.Color(0x4d443a), Y = WALK + .02;
    for (const pts of lines) {
      const l = measure(pts), at = (s, o) => { const p = along(l, s); return [p.x - Math.sin(p.dir) * o, p.z + Math.cos(p.dir) * o]; }, bare = (x, z) => !this.map.paved(x, z);
      for (let s = 2; s < l.len; s += 4) { const e = Math.min(l.len, s + 4), [x, z] = at((s + e) / 2, 0); if (bare(x, z)) for (const o of [-.75, .75]) slab2(this.rail, at(s, o), at(e, o), Y + .13, Y + .13, .05, steel); }
      for (let s = 2.3; s < l.len - .3; s += .75) { const [x, z] = at(s, 0); if (bare(x, z)) slab2(this.side, at(s, -1.25), at(s, 1.25), Y + .03, Y + .03, .12, wood); }
    }
  }
  /** Trains run through, stopping once at the station; `at` is where the player is. */
  update(dt, at) {
    for (const r of this.runs) {
      const { stop } = r, far = r.cars.length * r.long; r.served ??= stop === undefined || r.at > stop - 90;
      if (r.hold > 0) {
        r.hold -= dt; r.v = 0; if (r.standing) { const t = STAND - r.hold; r.open = Math.max(0, Math.min(1, (t - 1) / 1.3, (r.hold - 1.5) / 1.3)); }
        if (r.hold <= 0) { r.standing = false; r.open = 0; }
      } else {
        const left = stop - r.at, want = r.served ? r.speed : Math.min(r.speed, Math.sqrt(2 * Math.max(0, left)) + .05); r.v += Math.max(-1.6 * dt, Math.min(.9 * dt, want - r.v)); r.at += r.v * dt;
        if (!r.served && stop - r.at < .06) { r.at = stop; r.served = r.standing = true; r.hold = STAND; r.visit++; r.doors = r.cars.flatMap((_, i) => { const a = stop - i * r.long, k = r.back ? r.l.len - a : a, d = []; for (let n = -4; n <= 4; n++) { const o = r.first + n * r.every; if (Math.abs(o) < r.long / 2 - 1.5) d.push(k + o); } return d; }); }
        if (r.at > r.l.len + far + 30) { r.at = -40; r.v = r.speed; r.served = stop === undefined; r.hold = 12 + r.visit * 7 % 20; }
      }
      const s = r.at; r.paints.forEach((m, i) => m.userData.open.value.set(i === 2 ? -1 : 1, r.open));
      r.cars.forEach((m, i) => {
        const a = s - i * r.long, k = r.back ? r.l.len - a : a, h = r.long * .36; m.visible = false; if (k < h + 24 || k > r.l.len - h - 1) return;
        const p = along(r.l, k - h), q = along(r.l, k + h), y0 = this.railY(p.x, p.z), y1 = this.railY(q.x, q.z); if (y0 === null || y1 === null) return;
        m.visible = true; m.position.set((p.x + q.x) / 2, (y0 + y1) / 2 + .12, (p.z + q.z) / 2); const w = m.userData.turned; m.rotation.y = -Math.atan2(q.z - p.z, q.x - p.x) + (w ? Math.PI : 0); m.rotation.z = Math.atan2(y1 - y0, 2 * h) * (w ? -1 : 1);
      });
    }
    this.stations.update(dt, at);
  }
}

const within = (r, x, z) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > z) !== (r[j][1] > z) && x < (r[j][0] - r[i][0]) * (z - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
const pairs = l => l.slice(1).map((p, i) => [l[i], p]);
/** An upright wall between two heights that change along it. */
function side_(heap, a, b, lo, hi, c) { slab(heap, a, b, lo(...a), hi(...a), lo(...b), hi(...b), c); }
function slab(heap, a, b, a0, a1, b0, b1, c) {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (b[1] - a[1]) / d, nz = -(b[0] - a[0]) / d;
  heap.quad(heap.v(b[0], b0, b[1], nx, 0, nz, c), heap.v(a[0], a0, a[1], nx, 0, nz, c), heap.v(a[0], a1, a[1], nx, 0, nz, c), heap.v(b[0], b1, b[1], nx, 0, nz, c));
}
/** A flat band from a to b, w to either side. */
function slab2(heap, a, b, ya, yb, w, c) {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / d * w, nz = (b[0] - a[0]) / d * w;
  heap.quad(heap.v(a[0] - nx, ya, a[1] - nz, 0, 1, 0, c), heap.v(a[0] + nx, ya, a[1] + nz, 0, 1, 0, c), heap.v(b[0] + nx, yb, b[1] + nz, 0, 1, 0, c), heap.v(b[0] - nx, yb, b[1] - nz, 0, 1, 0, c));
}
function tower(h) {
  const s = STONE, y = v => h + v;
  return merge([tube([0, WATER - 1, 0], [0, y(1.2), 0], 3.4, s, 2.8, 22), tube([0, y(1.2), 0], [0, y(1.8), 0], 3.2, 0xb4ad9f, 3.2, 22), tube([0, y(1.8), 0], [0, y(7.6), 0], 2.4, s, 2.25, 22), tube([0, y(7.6), 0], [0, y(8.2), 0], 2.75, 0xb4ad9f, 2.75, 22), ball(2.35, 0, y(8.1), 0, 0x8d8678, 1, .85, 1, 24), tube([0, y(9.8), 0], [0, y(11.6), 0], .35, s, .05, 8),
    ...[0, 1, 2, 3, 4, 5, 6, 7].flatMap(i => [box(.62, 2.7, .3, 0, y(4.9), 2.22, 0x23292c).rotateY(i * Math.PI / 4), box(.9, .22, .5, 0, y(6.45), 2.2, 0xb4ad9f).rotateY(i * Math.PI / 4)])]);
}
