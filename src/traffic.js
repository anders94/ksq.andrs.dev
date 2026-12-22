// Cars that keep to their lane and stop at red; people who walk about.
import * as THREE from 'three';
import { along, measure, rng } from './map.js';
import { car, carLights, merge, tube, ball, box } from './shapes.js';
import { blob } from './surface.js';
import { PAINTS } from './street.js';

const M = new THREE.Matrix4(), N = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1), P = new THREE.Vector3(), C = new THREE.Color();

export class Traffic {
  constructor(map, street, scene, cars, people) {
    this.map = map; this.street = street; this.rand = rng(97);
    this.stop = new Map(map.signals.map(s => [s.edge * 2 + (s.fwd ? 1 : 0), s]));
    const inst = (g, m, n, shadow = true) => { const i = new THREE.InstancedMesh(g, m, n); i.frustumCulled = false; i.castShadow = shadow; i.receiveShadow = true; scene.add(i); return i; };
    this.meshes = [0, 1].map(k => [inst(car(k), street.shiny, cars), inst(carLights(k), street.glow, cars, false), inst(...blob(5.4, 2.7), cars, false)]);
    this.cars = Array.from({ length: cars }, (_, i) => ({ suv: i % 2, c: PAINTS[Math.floor(this.rand() * PAINTS.length)], live: false, v: 0, wait: 0 }));

    this.paths = map.walks.map(w => ({ ...measure(w.line), up: w.up })).filter(l => l.len > 25);
    this.turnQ = new THREE.Quaternion(); this.level = new THREE.Vector3(0, 0, 1);
    const cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .9 });
    this.parts = [
      inst(merge([tube([0, .84, 0], [.01, 1.42, 0], .15, 0xffffff, .19, 10), ball(.19, .01, 1.42, 0, 0xffffff, .8, .5, 1.1)]), cloth, people),
      inst(merge([ball(.1, .02, 1.66, 0, 0xffffff, 1, 1.2, .9), tube([0, 1.45, 0], [.01, 1.6, 0], .05, 0xffffff)]), cloth, people),
      inst(merge([ball(.108, -.005, 1.7, 0, 0xffffff, 1.02, 1.05, .98)]), cloth, people),
      inst(merge([tube([0, 0, 0], [0, -.8, 0], .085, 0xffffff, .06, 8), box(.25, .08, .1, .05, -.81, 0, 0x222222)]), cloth, people * 2),
      inst(merge([tube([0, 0, 0], [.03, -.58, 0], .055, 0xffffff, .04, 8), ball(.045, .035, -.62, 0, 0xb08468)]), cloth, people * 2)];
    const coats = [0x23262b, 0x8b2f2a, 0x2f4b6e, 0x5b5f45, 0xb58d52, 0x6f7378, 0xd9d4c8, 0x384a42, 0xc77a2c, 0x4b3552], skins = [0xe0b594, 0xc68e6a, 0x8d5a3c, 0x5b3a28, 0xf0c9ab], hairs = [0x1c1613, 0x3d291c, 0x6e4a2a, 0xa8845a, 0x777777, 0x7a2e2a], trousers = [0x23272e, 0x34425a, 0x4c4640, 0x15161a];
    const pick = a => a[Math.floor(this.rand() * a.length)];
    this.people = Array.from({ length: people }, (_, i) => {
      const p = { live: false, v: 1.1 + this.rand() * .6, h: .92 + this.rand() * .15, step: this.rand() * 6, off: (this.rand() - .5) * 1.3, dodge: 0, ax: 0, az: 0 }, coat = pick(coats), leg = pick(trousers);
      this.parts[0].setColorAt(i, C.set(coat)); this.parts[1].setColorAt(i, C.set(pick(skins))); this.parts[2].setColorAt(i, C.set(pick(hairs)));
      for (const k of [0, 1]) { this.parts[3].setColorAt(i * 2 + k, C.set(leg)); this.parts[4].setColorAt(i * 2 + k, C.set(coat)); } return p;
    });
  }

  place(c, me, first) {
    const { map } = this;
    for (let k = 0; k < 24; k++) {
      const i = Math.floor(this.rand() * map.edges.length), e = map.edges[i]; if (e.len < 12) continue;
      const s = this.rand() * e.len, p = along(e, s), d = Math.hypot(p.x - me.x, p.z - me.z);
      if (d > 330 || d < (first ? 25 : 130)) continue;
      const fwd = e.one || this.rand() < .5; Object.assign(c, { edge: i, fwd, s: fwd ? s : e.len - s, live: true, wait: 0, v: 5 });
      const t = this.target(c); if (this.cars.some(o => o !== c && o.live && Math.hypot(o.x - t.x, o.z - t.z) < 10)) continue;
      c.x = t.x; c.z = t.z; c.dir = t.dir; c.y = map.base(t.x, t.z, map.edges[i].up); c.tip = 0; return;
    }
    c.live = false;
  }
  target(c, ahead = 0) {
    const e = this.map.edges[c.edge], s = Math.min(e.len, c.s + ahead), p = along(e, c.fwd ? s : e.len - s), dir = c.fwd ? p.dir : p.dir + Math.PI;
    const right = c.fwd ? e.R : e.L, park = e.kind === 7 || e.kind === 6 ? 2.2 : 0;
    const off = e.one ? (e.R - e.L) / 2 + (e.lanes > 1 ? 1.6 * (c.suv ? 1 : -1) : 0) : Math.max(1.5, Math.min(right - park - 1.4, e.lanes >= 4 ? (c.suv ? 5 : 1.8) : 2));
    return { x: p.x - Math.sin(dir) * off, z: p.z + Math.cos(dir) * off, dir };
  }
  turn(c) {
    const { edges, at } = this.map, e = edges[c.edge], end = c.fwd ? e.b : e.a, dir = along(e, c.fwd ? e.len : 0).dir + (c.fwd ? 0 : Math.PI); let sum = 0; const can = [];
    for (const i of at[end]) {
      if (i === c.edge) continue; const o = edges[i], fwd = o.a === end; if (!fwd && o.one) continue;
      const d = along(o, fwd ? 0 : o.len).dir + (fwd ? 0 : Math.PI), a = Math.abs(Math.atan2(Math.sin(d - dir), Math.cos(d - dir))); if (a > 2.3) continue;
      const w = a < .5 ? 4 : 1; can.push([i, fwd, w]); sum += w;
    }
    let r = this.rand() * sum; for (const [i, fwd, w] of can) if ((r -= w) <= 0) { c.s -= e.len; c.edge = i; c.fwd = fwd; return true; }
    return false;
  }

  update(me, dt, first) {
    const n = [0, 0], honk = []; this.near = [];
    for (const c of this.cars) {
      if (!c.live || Math.hypot(c.x - me.x, c.z - me.z) > 400 || c.wait > 45) this.place(c, me, first);
      if (!c.live) continue;
      const e = this.map.edges[c.edge], stop = this.stop.get(c.edge * 2 + (c.fwd ? 1 : 0)); let want = [15, 13, 12, 11, 10.5, 9, 8][e.kind] ?? 8;
      if (stop && stop.now > 0 && c.s < stop.s + .5) want = Math.min(want, Math.sqrt(Math.max(0, stop.s - 3.2 - c.s) * 5));
      if (e.len - c.s < 14) want = Math.min(want, 6.5);
      const fx = Math.cos(c.dir), fz = Math.sin(c.dir), look = (x, z, r, keep, y = c.y) => { if (Math.abs(y - c.y) > 2.5) return; const dx = x - c.x, dz = z - c.z, f = dx * fx + dz * fz, l = Math.abs(dz * fx - dx * fz); if (f > 0 && f < 22 && l < r) want = Math.min(want, Math.sqrt(Math.max(0, f - keep) * 5)); };
      for (const o of this.cars) if (o !== c && o.live && Math.cos(o.dir - c.dir) > -.3) look(o.x, o.z, 1.7, 6.2, o.y);
      const was = want; look(me.x, me.z, 1.5, 4.5, me.y); if (want < was && want < 1 && c.v < 1.5 && !c.beeped && !me.flying) { c.beeped = true; honk.push(c); } else if (want === was && c.v > 4) c.beeped = false;
      c.v += Math.max(-7 * dt, Math.min(2.4 * dt, want - c.v)); c.v = Math.max(0, c.v); c.wait = c.v < .2 ? c.wait + dt : 0; c.s += c.v * dt;
      if (c.s >= e.len && !this.turn(c)) { c.live = false; continue; }
      const t = this.target(c, 1.5), dx = t.x - c.x, dz = t.z - c.z, d = Math.hypot(dx, dz);
      if (c.v > .1 && d > .05) { // drive towards the lane, never sideways into it
        const a = Math.atan2(dz, dx), turn = Math.atan2(Math.sin(a - c.dir), Math.cos(a - c.dir)); c.dir += Math.max(-1.8, Math.min(1.8, turn * 3)) * dt * Math.min(1, c.v / 2);
        const pull = 1 - Math.exp(-dt * Math.min(3, c.v * .5)); c.x += dx * pull * .35 + Math.cos(c.dir) * c.v * dt * .65 + dx / d * c.v * dt * .35 * Math.min(1, d); c.z += dz * pull * .35 + Math.sin(c.dir) * c.v * dt * .65 + dz / d * c.v * dt * .35 * Math.min(1, d);
      }
      if (this.map.hilly(c.x, c.z)) {
        const up = this.map.edges[c.edge].up, h = o => this.map.base(c.x + Math.cos(c.dir) * o, c.z + Math.sin(c.dir) * o, up), y = h(0), k = Math.min(1, dt * 8);
        c.y += (y - c.y) * (Math.abs(y - c.y) > 2 ? 1 : k); c.tip += (Math.atan2(Math.max(-.6, Math.min(.6, h(1.4) - h(-1.4))), 2.8) - c.tip) * k;
      } else c.y = c.tip = 0;
      M.compose(P.set(c.x, c.y, c.z), Q.setFromAxisAngle(UP, -c.dir).multiply(this.turnQ.setFromAxisAngle(this.level, c.tip)), ONE); const k = c.suv, i = n[k]++; for (const m of this.meshes[k]) m.setMatrixAt(i, M); this.meshes[k][0].setColorAt(i, C.set(c.c));
      if (Math.hypot(c.x - me.x, c.z - me.z) < 14 && Math.abs(c.y - (me.y ?? 0)) < 2.5) this.near.push(c);
    }
    this.meshes.forEach((ms, k) => ms.forEach(m => { m.count = n[k]; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }));
    this.crowd(me, dt, first); return honk;
  }

  crowd(me, dt, first) {
    let n = 0; const [body, head, hair, legs, arms] = this.parts;
    this.people.forEach((p, i) => {
      if (!p.live || Math.hypot(p.x - me.x, p.z - me.z) > 150) for (let k = 0, ok = p.live = false; k < 30 && !ok; k++) {
        const l = this.paths[Math.floor(this.rand() * this.paths.length)], s = this.rand() * l.len, q = along(l, s), d = Math.hypot(q.x - me.x, q.z - me.z);
        if (d < 140 && d > (first ? 5 : 60)) { Object.assign(p, { l, s, back: this.rand() < .5, live: ok = true, x: q.x, z: q.z, ax: 0, az: 0 }); }
      }
      let show = p.live ? 1 : 0;
      if (show) {
        p.s += (p.back ? -1 : 1) * p.v * dt; if (p.s < 0 || p.s > p.l.len) { p.back = !p.back; p.s = Math.max(0, Math.min(p.l.len, p.s)); }
        const q = along(p.l, p.s), dir = q.dir + (p.back ? Math.PI : 0), dx = q.x - me.x, dz = q.z - me.z, d = Math.hypot(dx, dz);
        const run = d < 3.2 && !me.flying ? (3.2 - d) / (d || 1) * .55 : 0; p.ax += (dx * run - p.ax) * Math.min(1, dt * 5); p.az += (dz * run - p.az) * Math.min(1, dt * 5);
        p.x = q.x - Math.sin(dir) * p.off + p.ax; p.z = q.z + Math.cos(dir) * p.off + p.az; p.step += p.v * dt * 4.4;
        M.compose(P.set(p.x, this.map.level(p.x, p.z, p.l.up) + Math.abs(Math.cos(p.step)) * .025, p.z), Q.setFromAxisAngle(UP, -dir), P.clone().setScalar(p.h));
      } else M.makeScale(0, 0, 0);
      const sw = Math.sin(p.step) * .48; body.setMatrixAt(i, M); head.setMatrixAt(i, M); hair.setMatrixAt(i, M);
      for (const k of [0, 1]) {
        const s = k ? 1 : -1; legs.setMatrixAt(i * 2 + k, N.makeRotationZ(sw * s).setPosition(0, .87, s * .085).premultiply(M)); arms.setMatrixAt(i * 2 + k, N.makeRotationZ(-sw * s * .8).setPosition(0, 1.42, s * .215).premultiply(M));
      }
      n++;
    });
    for (const m of this.parts) m.instanceMatrix.needsUpdate = true;
  }
}
