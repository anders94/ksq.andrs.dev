// Cars that keep to their lane and stop at red; people who walk about.
import * as THREE from 'three';
import { along, measure, rng } from './map.js';
import { KINDS, PAINTS, beam, carPaint, rim, shell } from './cars.js';
import { Crowd } from './people.js';
import { Cyclists } from './cyclists.js';
import { shared } from './sky.js';
import { blob } from './surface.js';

const M = new THREE.Matrix4(), N = new THREE.Matrix4(), R = new THREE.Matrix4(), S = new THREE.Vector3(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1), P = new THREE.Vector3(), C = new THREE.Color();

export class Traffic {
  constructor(map, street, scene, cars, people, bikes) {
    this.map = map; this.street = street; this.rand = rng(97);
    this.stop = new Map(map.signals.map(s => [s.edge * 2 + (s.fwd ? 1 : 0), s]));
    const inst = (g, m, n, shadow = true) => { const i = new THREE.InstancedMesh(g, m, n); i.frustumCulled = false; i.castShadow = shadow; i.receiveShadow = true; scene.add(i); return i; };
    this.meshes = KINDS.map((_, k) => { const n = Math.ceil(cars * [.36, .4, .16, .12][k]) + 1, paint = carPaint(k, true), body = fine => { const g = shell(k, fine); g.setAttribute('brake', new THREE.InstancedBufferAttribute(new Float32Array(n), 1)); return inst(g, paint, n); }; return [body(true), inst(...blob(5.4, 2.7), n, false), inst(...beam(), n, false), body(false)]; });
    this.wheels = inst(rim(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .5, metalness: .2 }), cars * 4);
    const room = this.meshes.map(m => m[1].instanceMatrix.count); // each kind has its share
    this.cars = Array.from({ length: cars }, (_, i) => { let kind = [1, 0, 1, 0, 2, 1, 0, 3][i % 8]; if (!room[kind]) kind = room.findIndex(n => n); room[kind]--; return { kind, suv: i % 2, c: kind === 3 && this.rand() < .8 ? 0xeeeeec : PAINTS[Math.floor(this.rand() * PAINTS.length)], live: false, v: 0, wait: 0, roll: 0, steer: 0, brake: 0 }; });

    this.paths = map.walks.map(w => ({ ...measure(w.line), up: w.up })).filter(l => l.len > 25);
    this.turnQ = new THREE.Quaternion(); this.level = new THREE.Vector3(0, 0, 1); this.crowded = new Crowd(scene, people, this.rand);
    this.riders = new Cyclists(this, scene, bikes);
    this.people = Array.from({ length: people }, () => ({ live: false, v: 1.1 + this.rand() * .6, h: .92 + this.rand() * .14, step: this.rand() * 6, off: (this.rand() - .5) * 1.3, ax: 0, az: 0 }));
  }

  place(c, me, first) {
    const { map } = this;
    for (let k = 0; k < 24; k++) {
      const i = Math.floor(this.rand() * map.edges.length), e = map.edges[i]; if (e.len < 12) continue;
      const s = this.rand() * e.len, p = along(e, s), d = Math.hypot(p.x - me.x, p.z - me.z);
      if (d > 330 || d < (first ? 25 : 130)) continue;
      const fwd = e.one || this.rand() < .5; Object.assign(c, { edge: i, fwd, s: fwd ? s : e.len - s, live: true, wait: 0, v: 5, next: null });
      const t = this.target(c); if (this.cars.some(o => o !== c && o.live && Math.hypot(o.x - t.x, o.z - t.z) < 10)) continue;
      c.x = t.x; c.z = t.z; c.dir = t.dir; c.y = map.base(t.x, t.z, map.edges[i].up); c.tip = 0; return;
    }
    c.live = false;
  }
  target(c, ahead = 0) {
    const e = this.map.edges[c.edge], s = Math.min(e.len, c.s + ahead), p = along(e, c.fwd ? s : e.len - s), dir = c.fwd ? p.dir : p.dir + Math.PI;
    const right = c.fwd ? e.R : e.L, park = e.kind === 7 || e.kind === 6 ? 2.2 : 0;
    const off = e.one ? (e.R - e.L) / 2 + (e.lanes > 1 ? 1.6 * (c.suv ? 1 : -1) : 0) : Math.max(1.5, Math.min(right - park - 1.4, e.lanes >= 4 ? (c.suv ? 5 : 1.8) : 2));
    c.off = off; return { x: p.x - Math.sin(dir) * off, z: p.z + Math.cos(dir) * off, dir };
  }
  /** Settles which street comes next. */
  choose(c) {
    c.next = null;
    const { edges, at } = this.map, e = edges[c.edge], end = c.fwd ? e.b : e.a, dir = along(e, c.fwd ? e.len : 0).dir + (c.fwd ? 0 : Math.PI); let sum = 0; const can = [];
    for (const i of at[end]) {
      if (i === c.edge) continue; const o = edges[i], fwd = o.a === end; if (!fwd && o.one) continue;
      const d = along(o, fwd ? 0 : o.len).dir + (fwd ? 0 : Math.PI), a = Math.abs(Math.atan2(Math.sin(d - dir), Math.cos(d - dir))); if (a > 2.3) continue;
      const w = (a < .5 ? 4 : 1) * (c.bike ? o.lane ? 3 : o.kind === 0 ? 0 : o.kind === 1 ? .2 : 1 : 1); if (!w) continue; can.push([i, fwd, w]); sum += w;
    }
    let r = this.rand() * sum; for (const [i, fwd, w] of can) if ((r -= w) <= 0) { c.next = { edge: i, fwd }; return; }
  }
  turn(c) {
    if (!c.next) this.choose(c); if (!c.next) return false;
    c.s -= this.map.edges[c.edge].len; Object.assign(c, c.next); c.next = null; return true;
  }

  update(me, dt, first) {
    for (const m of this.meshes) for (const q of m) q.count = 0; const honk = []; let w = 0; this.near = [];
    for (const c of this.cars) {
      if (!c.live || Math.hypot(c.x - me.x, c.z - me.z) > 400 || c.wait > 45) this.place(c, me, first);
      if (!c.live) continue;
      const e = this.map.edges[c.edge], stop = this.stop.get(c.edge * 2 + (c.fwd ? 1 : 0)); let want = [15, 13, 12, 11, 10.5, 9, 8][e.kind] ?? 8;
      if (stop && stop.now > 0 && c.s < stop.s + .5) want = Math.min(want, Math.sqrt(Math.max(0, stop.s - 3.2 - c.s) * 5));
      if (e.len - c.s < 14) want = Math.min(want, 6.5);
      const left = e.len - c.s; if (left < 24 && !c.next) this.choose(c);
      const fx = Math.cos(c.dir), fz = Math.sin(c.dir), look = (x, z, r, keep, y = c.y) => { if (Math.abs(y - c.y) > 2.5) return; const dx = x - c.x, dz = z - c.z, f = dx * fx + dz * fz, l = Math.abs(dz * fx - dx * fz); if (f > 0 && f < 22 && l < r) want = Math.min(want, Math.sqrt(Math.max(0, f - keep) * 5)); };
      for (const o of this.cars) if (o !== c && o.live) {
        if (o.edge === c.edge && o.fwd === c.fwd && Math.abs(o.off - c.off) < 1.5) { const gap = o.s - c.s; if (gap > 0 && gap < 22) want = Math.min(want, Math.sqrt(Math.max(0, gap - 6.2) * 5)); } // one lane for both: whoever is behind gives way
        else { if (Math.cos(o.dir - c.dir) > -.3) look(o.x, o.z, 1.7, 6.2, o.y); if (c.next && o.edge === c.next.edge && o.fwd === c.next.fwd && left + o.s < 22) want = Math.min(want, Math.sqrt(Math.max(0, left + o.s - 6.2) * 5)); } // no room round the corner yet
      }
      for (const o of this.riders.list) if (o.live && Math.cos(o.dir - c.dir) > -.3) look(o.x, o.z, 1.4, 4.2, o.y);
      const was = want; look(me.x, me.z, 1.5, 4.5, me.y); if (want < was && want < 1 && c.v < 1.5 && !c.beeped && !me.flying) { c.beeped = true; honk.push(c); } else if (want === was && c.v > 4) c.beeped = false;
      const before = c.v, faced = c.dir; c.v += Math.max(-7 * dt, Math.min(2.4 * dt, want - c.v)); c.v = Math.max(0, c.v); c.wait = c.v < .2 ? c.wait + dt : 0; c.s += c.v * dt;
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
      M.compose(P.set(c.x, c.y, c.z), Q.setFromAxisAngle(UP, -c.dir).multiply(this.turnQ.setFromAxisAngle(this.level, c.tip)), ONE); const k = c.kind, K = KINDS[k].wheel, far = Math.hypot(c.x - me.x, c.z - me.z) > 60, [fine, dark, light, plain] = this.meshes[k], body = far ? plain : fine, i = body.count++; for (const m of [dark, light]) m.setMatrixAt(m.count++, M); body.setMatrixAt(i, M); body.setColorAt(i, C.set(c.c));
      c.roll = (c.roll + c.v * dt / K[2]) % 6.2832; c.brake += ((c.v < before - .8 * dt || c.v < .3 ? 1 : 0) - c.brake) * Math.min(1, dt * 9); body.geometry.attributes.brake.setX(i, c.brake);
      if (dt) c.steer += (Math.max(-.5, Math.min(.5, Math.atan2(Math.sin(c.dir - faced), Math.cos(c.dir - faced)) / dt * 2.7 / Math.max(2, c.v))) - c.steer) * Math.min(1, dt * 6);
      if (!far) for (let j = 0; j < 4; j++) { const s = j % 2 ? -1 : 1, x = K[j >> 1]; this.wheels.setMatrixAt(w++, N.makeRotationY((s < 0 ? Math.PI : 0) - (j < 2 ? c.steer : 0)).multiply(R.makeRotationZ(-s * c.roll)).scale(S.set(K[2], K[2], K[2])).setPosition(x, K[2], s * (KINDS[k].w - .13)).premultiply(M)); }
      if (Math.hypot(c.x - me.x, c.z - me.z) < 14 && Math.abs(c.y - (me.y ?? 0)) < 2.5) this.near.push(c);
    }
    this.meshes.forEach(ms => ms.forEach(m => { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }));
    this.wheels.count = w; this.wheels.instanceMatrix.needsUpdate = true; for (const m of this.meshes) { m[0].geometry.attributes.brake.needsUpdate = m[3].geometry.attributes.brake.needsUpdate = true; m[2].visible = shared.uNight.value > .05; }
    this.riders.update(me, dt, first); this.crowd(me, dt, first); return honk;
  }

  crowd(me, dt, first) {
    this.crowded.begin();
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
        this.crowded.put(i, p.x, this.map.level(p.x, p.z, p.l.up) - .012 + Math.abs(Math.cos(p.step)) * .02, p.z, dir, p.h, p.step, d > 38);
      }
    });
    this.crowded.done();
  }
}
