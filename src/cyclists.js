// Other people on bikes: they keep to the bike lanes where there are any, and stop at red.
import * as THREE from 'three';
import { along, rng } from './map.js';
import { bars, bikeFrame, cycle, merge, box, wheel } from './shapes.js';
import { Crowd, RIDERS, rider } from './people.js';

const M = new THREE.Matrix4(), N = new THREE.Matrix4(), R = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YZX'), P = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1), C = new THREE.Color();
const FRAMES = [0x1c1e21, 0x8f2a24, 0x28527a, 0xc9ccce, 0x2f5a43, 0xc8862c, 0x5a5f66], BLUE = 0x2e6fa3;

export class Cyclists {
  constructor(traffic, scene, count) {
    const { map, street } = traffic; this.traffic = traffic; this.map = map; const rand = this.rand = rng(311); this.near = []; this.sides(); this.good = map.edges.map((e, i) => i).filter(i => map.edges[i].lane && map.edges[i].len > 20);
    const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .45, metalness: .15 }), inst = (g, m, n = count) => { const o = new THREE.InstancedMesh(g, m, n); o.frustumCulled = false; o.castShadow = o.receiveShadow = true; o.count = 0; scene.add(o); return o; };
    this.own = inst(cycle(), metal); this.hired = inst(merge([bikeFrame(), bars().translate(.42, 1, 0)]), metal); this.simple = inst(cycle(true), metal); this.wheels = inst(wheel(), metal, count * 2);
    this.lights = inst(merge([box(.05, .05, .06, .47, .98, 0, 0xfff1d6), box(.03, .06, .05, -.31, .88, 0, 0xff2412)]), street.glow); this.lights.castShadow = false;
    this.people = new Crowd(scene, count, rand, rider, RIDERS);
    this.list = Array.from({ length: count }, (_, i) => ({ bike: true, hired: rand() < .4, c: FRAMES[Math.floor(rand() * FRAMES.length)], top: 4.6 + rand() * 2.4, live: false, v: 0, s: 0, wait: 0, crank: rand() * 6, spin: 0, lean: 0, tip: 0, i }));
  }
  /** How far right of a road's middle line one rides, each way: in the lane, or clear of parked cars' doors. */
  sides() {
    const { map } = this, cells = new Map(), key = (x, z) => `${Math.floor(x / 12)},${Math.floor(z / 12)}`;
    for (const { kind, line, up } of map.paint) if (kind === 3 || kind === 4) for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]), dir = Math.atan2(b[1] - a[1], b[0] - a[0]); for (let s = 0; s <= l; s += 3) { const x = a[0] + (b[0] - a[0]) * s / (l || 1), z = a[1] + (b[1] - a[1]) * s / (l || 1), k = key(x, z); cells.has(k) || cells.set(k, []); cells.get(k).push([x, z, dir, kind, up]); }
    }
    for (const e of map.edges) {
      const found = { 3: [[], []], 4: [[], []] };
      for (const f of [.3, .5, .7]) {
        const p = along(e, e.len * f), c = Math.cos(p.dir), s = Math.sin(p.dir);
        for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const [x, z, dir, kind, up] of cells.get(key(p.x + i * 12, p.z + j * 12)) ?? []) {
          const dx = x - p.x, dz = z - p.z, off = dz * c - dx * s; if (up !== e.up || Math.abs(dx * c + dz * s) > 3 || Math.abs(Math.cos(dir - p.dir)) < .95) continue;
          if (off > 0 && off < e.R + .3) found[kind][0].push(off); else if (off < 0 && -off < e.L + .3) found[kind][1].push(-off);
        }
      }
      const mid = a => a.sort((p, q) => p - q)[a.length >> 1]; e.lane = found[3].some(a => a.length);
      e.side = [e.R, e.L].map((wide, k) => mid(found[3][k]) ?? Math.max(.7, found[4][k].length ? mid(found[4][k]) - 2 : wide - 1));
    }
  }
  target(c, ahead = 0) { const e = this.map.edges[c.edge], s = Math.min(e.len, c.s + ahead), p = along(e, c.fwd ? s : e.len - s), dir = c.fwd ? p.dir : p.dir + Math.PI, off = e.side[c.fwd ? 0 : 1]; return { x: p.x - Math.sin(dir) * off, z: p.z + Math.cos(dir) * off, dir }; }
  place(c, me, first) {
    const { map, rand } = this; c.live = false;
    for (let k = 0; k < 40; k++) {
      const any = rand() < .25, i = any ? Math.floor(rand() * map.edges.length) : this.good[Math.floor(rand() * this.good.length)], e = map.edges[i]; if (!e || e.len < 12 || e.kind === 0 || (any && e.kind === 1)) continue;
      const s = rand() * e.len, fwd = e.one || rand() < .5, was = along(e, s), d = Math.hypot(was.x - me.x, was.z - me.z); if (d > 240 || d < (first ? 12 : 110)) continue;
      Object.assign(c, { edge: i, fwd, s: fwd ? s : e.len - s, wait: 0, v: 4, next: null }); const t = this.target(c); if (this.list.some(o => o !== c && o.live && Math.hypot(o.x - t.x, o.z - t.z) < 5) || this.traffic.cars.some(o => o.live && Math.hypot(o.x - t.x, o.z - t.z) < 5)) continue;
      Object.assign(c, { x: t.x, z: t.z, dir: t.dir, y: map.base(t.x, t.z, e.up), tip: 0, lean: 0, live: true }); return;
    }
  }
  update(me, dt, first) {
    const { map, traffic } = this; this.near = []; for (const m of [this.own, this.hired, this.simple, this.wheels, this.lights]) m.count = 0; this.people.begin();
    for (const c of this.list) {
      const away = c.live ? Math.hypot(c.x - me.x, c.z - me.z) : 1e9; if (away > 290 || (c.wait > 40 && away > 90)) this.place(c, me, first); if (!c.live) continue;
      const e = map.edges[c.edge], stop = traffic.stop.get(c.edge * 2 + (c.fwd ? 1 : 0)); let want = c.top;
      if (stop && stop.now > 0 && c.s < stop.s + .5) want = Math.min(want, Math.sqrt(Math.max(0, stop.s - 1.6 - c.s) * 4)); if (e.len - c.s < 7) want = Math.min(want, 4.2);
      const fx = Math.cos(c.dir), fz = Math.sin(c.dir), look = (x, z, y, r, keep) => { if (Math.abs(y - c.y) > 2.5) return; const dx = x - c.x, dz = z - c.z, f = dx * fx + dz * fz, l = Math.abs(dz * fx - dx * fz); if (f > 0 && f < 14 && l < r) want = Math.min(want, Math.sqrt(Math.max(0, f - keep) * 4)); };
      for (const o of traffic.cars) if (o.live && Math.cos(o.dir - c.dir) > -.3) look(o.x, o.z, o.y, 1.3, 3.6); for (const o of this.list) if (o !== c && o.live && Math.cos(o.dir - c.dir) > -.3) look(o.x, o.z, o.y, .6, 2.3); look(me.x, me.z, me.y ?? 0, .8, 2.4);
      const slowing = want < c.v - .2; c.v = Math.max(0, c.v + Math.max(-4.5 * dt, Math.min(1.3 * dt, want - c.v))); c.wait = c.v < .2 ? c.wait + dt : 0; c.s += c.v * dt; if (c.s >= e.len && !traffic.turn(c)) { if (e.one) { c.live = false; continue; } c.fwd = !c.fwd; c.s = 0; } // back the way they came
      const t = this.target(c, 2.2), dx = t.x - c.x, dz = t.z - c.z, faced = c.dir;
      if (c.v > .1) {
        const a = Math.atan2(dz, dx), turn = Math.atan2(Math.sin(a - c.dir), Math.cos(a - c.dir)); c.dir += Math.max(-2.2, Math.min(2.2, turn * 3.2)) * dt * Math.min(1, c.v / 2);
        const pace = Math.hypot(dx, dz) > 4 ? 1.12 : 1; c.x += Math.cos(c.dir) * c.v * dt * pace; c.z += Math.sin(c.dir) * c.v * dt * pace; // catch up with the line, if behind
      }
      if (Math.hypot(dx, dz) > 14) { c.live = false; continue; }
      if (dt) c.lean += (Math.max(-.35, Math.min(.35, Math.atan2(Math.sin(c.dir - faced), Math.cos(c.dir - faced)) / dt * c.v * .09)) - c.lean) * Math.min(1, dt * 5);
      if (map.hilly(c.x, c.z)) { const h = o => map.base(c.x + Math.cos(c.dir) * o, c.z + Math.sin(c.dir) * o, map.edges[c.edge].up), y = h(0), k = Math.min(1, dt * 8); c.y += (y - c.y) * (Math.abs(y - c.y) > 2 ? 1 : k); c.tip += (Math.atan2(Math.max(-.4, Math.min(.4, h(.6) - h(-.6))), 1.2) - c.tip) * k; } else { c.tip = 0; c.y += (map.level(c.x, c.z, map.edges[c.edge].up) - c.y) * Math.min(1, dt * 12); }
      if (!slowing && c.v > .4) c.crank -= c.v * 1.15 * dt; c.spin = (c.spin - c.v * dt / .34) % 6.2832; const d = Math.hypot(c.x - me.x, c.z - me.z), far = d > 42;
      M.compose(P.set(c.x, c.y, c.z), Q.setFromEuler(E.set(c.lean, -c.dir, c.tip)), ONE); const b = far ? this.simple : c.hired ? this.hired : this.own; b.setColorAt(b.count, C.set(c.hired ? far ? BLUE : 0xffffff : c.c)); b.setMatrixAt(b.count++, M); this.lights.setMatrixAt(this.lights.count++, M);
      if (!far) for (const x of [.58, -.55]) this.wheels.setMatrixAt(this.wheels.count++, N.makeTranslation(x, .34, 0).multiply(R.makeRotationZ(c.spin)).premultiply(M));
      this.people.pose(c.i, M, c.crank, 0, far); if (d < 6 && Math.abs(c.y - (me.y ?? 0)) < 2.5) this.near.push(c);
    }
    for (const m of [this.own, this.hired, this.simple, this.wheels, this.lights]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; } this.people.done();
  }
}
