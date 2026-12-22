// Charles/MGH and Lechmere: platforms along the tracks, and the people who wait there, board and get off.
import * as THREE from 'three';
import { along, rng } from './map.js';
import { Heap } from './city.js';
import { box, merge } from './shapes.js';
import { Crowd } from './people.js';
import { shared } from './sky.js';
import { LINES } from './trains.js';

const EDGE = 1.56, BACK = 5.95, TOP = 1.1, EACH = 20; // metres from the middle of the track, height of the platform, people on each
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1);

export class Stations {
  constructor(bridges, scene, places) {
    this.bridges = bridges; this.rand = rng(523); this.sides = []; this.glass = new Heap(); this.lights = []; this.lit = []; const pane = new THREE.Color(0x9fb4b8);
    for (const { run, from, to, name, line } of places) this.platform(run, from, to, this.board(name, LINES[line].hue), pane);
    const { group } = bridges, lamp = new THREE.MeshStandardMaterial({ color: 0xf4f1e6, emissive: 0xfff2d8, emissiveIntensity: 1 });
    lamp.onBeforeCompile = s => { s.uniforms.uNight = shared.uNight; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= .15 + uNight * 1.6;'); };
    // What stands under the canopy is lit by its lamps after dark.
    const under = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .85 }); under.customProgramCacheKey = () => 'platform';
    under.onBeforeCompile = s => { s.uniforms.uNight = shared.uNight; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(1., .93, .8) * uNight * .3;'); };
    const deck = new THREE.Mesh(merge(this.lit), under); deck.castShadow = deck.receiveShadow = true; group.add(deck);
    group.add(this.glass.mesh(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .06, transparent: true, opacity: .26, side: THREE.DoubleSide, depthWrite: false })), new THREE.Mesh(merge(this.lights), lamp));
    const all = this.sides.length * EACH; this.crowd = new Crowd(scene, all, this.rand); let i = 0;
    for (const S of this.sides) for (let k = 0; k < EACH; k++) {
      const p = { i: i++, h: .93 + this.rand() * .13, pace: 1.15 + this.rand() * .4, step: this.rand() * 6, stride: 0, dir: null, y: 0, path: [], state: 'in', wait: 0 }; if (k < EACH * .65) { this.spot(S, p); p.state = 'wait'; } S.people.push(p);
    }
  }
  /** A point beside the track: s along it, o out from it. */
  at(S, s, o) { const p = along(S.run.l, s); return { x: p.x - Math.sin(p.dir) * o * S.k, z: p.z + Math.cos(p.dir) * o * S.k, dir: p.dir }; }
  board(name, hue) {
    const c = document.createElement('canvas'); c.width = 640; c.height = 112; const g = c.getContext('2d'); g.fillStyle = '#' + new THREE.Color(hue).getHexString(); g.fillRect(0, 0, 640, 112); g.fillStyle = '#f4f4f0'; g.fillRect(0, 98, 640, 6); g.font = '700 64px Helvetica, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name, 320, 52);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; const m = new THREE.MeshStandardMaterial({ map: t, roughness: .5, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: .25 }); return m;
  }
  platform(run, from, to, sign, pane) {
    const B = this.bridges, k = run.back ? -1 : 1, S = { run, k, from, to, people: [], exit: to - 5.2 }, n = Math.round((to - from) / 6), L = (to - from) / n, stone = 0xa5a29b, steel = 0x55606a; this.sides.push(S); run.stop = (run.back ? run.l.len - (from + to) / 2 : (from + to) / 2) + run.long * (run.cars.length - 1) / 2; // where the middle of the first car comes to rest
    const put = (g, s, o, y = S.y(s)) => { const p = this.at(S, s, o); this.lit.push(g.rotateY(-p.dir).translate(p.x, y, p.z)); };
    S.y = s => { const p = along(run.l, s); return B.railY(p.x, p.z) ?? 6; };
    for (let i = 0; i < n; i++) {
      const s = from + (i + .5) * L, l = L + .22, y = S.y(s), mid = (EDGE + BACK) / 2;
      put(merge([box(l, .5, BACK - EDGE, 0, TOP - .25, 0, stone), box(l, .02, .6, 0, TOP + .005, -k * ((BACK - EDGE) / 2 - .32), 0xd1a93a), box(l, .16, 4.9, 0, 4.55, -k * .15, 0x7f8c92), box(l, .1, .16, 0, 4.42, k * 1.55, steel), box(.16, 3.4, .16, 0, 2.8, k * 1.75, steel), box(.12, .12, 3.6, 0, 4.4, 0, steel), box(l, .1, .08, 0, 2.1, k * 2.16, steel)]), s, mid);
      const lamp = this.at(S, s, 2.9); this.lights.push(box(2.6, .05, .16, 0, 4.44, 0, 0xffffff).rotateY(-lamp.dir).translate(lamp.x, y, lamp.z));
      if (i % 3 === 1 && i < n - 1) put(merge([box(1.9, .07, .44, 0, TOP + .46, 0, 0x7a5636), box(1.9, .34, .05, 0, TOP + .76, k * .22, 0x7a5636), ...[-.75, .75].map(x => box(.06, .46, .4, x, TOP + .23, 0, 0x33383b))]), s + 1.4, 5.35);
      if (i % 4 === 2) { const p = this.at(S, s + L / 2, 5.3); for (const f of [0, Math.PI]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(3.4, .6), sign); m.position.set(p.x, y + 3.35, p.z); m.rotation.y = -p.dir + f; m.translateZ(.02); B.group.add(m); } }
      const a = this.at(S, s - L / 2, BACK), b = this.at(S, s + L / 2, BACK), d = Math.hypot(b.x - a.x, b.z - a.z) || 1, nx = (b.z - a.z) / d, nz = -(b.x - a.x) / d, g = this.glass, v = (q, h) => g.v(q.x, y + h, q.z, nx, 0, nz, pane); g.quad(v(b, TOP), v(a, TOP), v(a, 4.45), v(b, 4.45));
      if (i % 3 === 1) { const p = this.at(S, s, 4.4); if (!B.map.paved(p.x, p.z) && !B.map.walls.near(p.x, p.z, 1).some(w => w.y0 < 1 && w.y1 > 1)) B.post(p.x, p.z, -.3, y + .6, .4); }
    }
    // The way down to the street.
    put(merge([box(3.2, 2.5, .1, 0, TOP + 1.25, k * .85, 0x6f7a80), box(3.2, 2.5, .1, 0, TOP + 1.25, -k * .85, 0x6f7a80), box(.1, 2.5, 1.8, 1.6, TOP + 1.25, 0, 0x6f7a80), box(.06, 2.3, 1.55, -1.2, TOP + 1.15, 0, 0x101214), box(3.4, .12, 2, 0, TOP + 2.55, 0, 0x3c4448)]), to - 2.6, 4.75);
  }
  spot(S, p) { // somewhere to stand, not on top of anyone
    for (let k = 0; k < 12; k++) { p.s = S.from + 3 + this.rand() * (S.to - S.from - 11); p.o = 2.7 + this.rand() * 1.9; if (!S.people.some(q => { if (q === p || q.state !== 'wait' && q.state !== 'come') return false; const [s, o] = q.path.at(-1) ?? [q.s, q.o]; return Math.hypot(s - p.s, o - p.o) < .8; })) break; }
    p.face = -Math.PI / 2 + (this.rand() - .5) * 1.8;
  }
  update(dt, at) {
    const { rand } = this; this.crowd.begin();
    for (const S of this.sides) {
      const { run } = S, open = run.open > .85, mid = this.at(S, (S.from + S.to) / 2, 0), close = !at || Math.hypot(mid.x - at.x, mid.z - at.z) < 420;
      for (const p of S.people) {
        p.wait -= dt;
        if (open && run.visit !== p.visit) { // once for each train
          if (p.state === 'wait' && rand() < .9) { p.visit = run.visit; p.state = 'board'; p.wait = 1.5 + rand() * 4; const d = run.doors.reduce((a, b) => Math.abs(b - p.s) < Math.abs(a - p.s) ? b : a); p.path = [[d + (rand() - .5) * .5, 2.1], [d, .9]]; }
          else if (p.state === 'in') { p.visit = run.visit; p.state = 'off'; p.wait = rand() * 3; p.s = run.doors[Math.floor(rand() * run.doors.length)]; p.o = .9; p.path = [[p.s + (rand() - .5), 2.6 + rand()], [S.exit - 1.5, 3.6 + rand() * 1.6], [S.exit + 1.2, 4.75]]; p.dir = null; }
          else p.visit = run.visit;
        }
        if (p.state === 'board' && !open) { p.state = 'wait'; p.path = []; if (p.o < 2.2) { if (p.o < 1.6) { p.state = 'in'; continue; } p.o = 2.3; } }
        if (p.state === 'out' && p.wait < 0) { const s = S.exit + 1.2; this.spot(S, p); p.path = [[S.exit - 1.5, 3.4 + rand() * 1.6], [p.s, p.o]]; p.s = s; p.o = 4.75; p.state = 'come'; p.dir = null; }
        if (p.state === 'in' || p.state === 'out' || (p.state === 'off' && p.wait > 0)) continue;
        let go = 0, want = p.face;
        if (p.path.length && p.wait <= 0) {
          const [s, o] = p.path[0], a = s - p.s, b = o - p.o, d = Math.hypot(a, b), m = Math.min(d, p.pace * dt); if (d > 1e-3) { p.s += a / d * m; p.o += b / d * m; want = Math.atan2(b, a); } go = 1;
          if (d - m < .05) { p.path.shift(); if (!p.path.length) { if (p.state === 'board') p.state = 'in'; else if (p.state === 'off') { p.state = 'out'; p.wait = 8 + rand() * 50; } else p.state = 'wait'; if (p.state !== 'wait') continue; } }
        }
        p.dir ??= want; const turn = Math.atan2(Math.sin(want - p.dir), Math.cos(want - p.dir)); p.dir += turn * Math.min(1, dt * 7); p.stride += (go - p.stride) * Math.min(1, dt * 6); p.step += p.pace * dt * 4.4 * go;
        if (!close) continue; const w = this.at(S, p.s, p.o), y = S.y(p.s) + TOP - .012 + Math.abs(Math.cos(p.step)) * .02 * p.stride; // out from the track is to its right on one side and to its left on the other
        this.crowd.pose(p.i, M.compose(P.set(w.x, y, w.z), Q.setFromAxisAngle(UP, -(w.dir + p.dir * S.k)), ONE.setScalar(p.h)), p.step, p.stride, at ? Math.hypot(w.x - at.x, w.z - at.z) > 45 : false);
      }
    }
    this.crowd.done();
  }
}
