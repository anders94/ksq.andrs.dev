// What stands along the streets: trees, lamps, signals, parked cars, docks, the T, the train.
import * as THREE from 'three';
import { WALK, WATER, along, measure, rng } from './map.js';
import { box, tube, ball, merge, car, carLights, tree, leafPicture, bikeFrame, wheel, bars } from './shapes.js';
import { shared } from './sky.js';

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), C = new THREE.Color();
export const PAINTS = [0xd9dadb, 0x9b9fa3, 0x24272a, 0x3b3f44, 0x24364f, 0x6b1f1f, 0xc8c4ba, 0x31463d, 0x7f8a95, 0xf0f0ee];

/** Many of one thing, of which only those near the player are drawn. */
class Near {
  constructor(items, radius, max, meshes, inner = 0) {
    this.items = items; this.radius = radius; this.inner = inner; this.max = max;
    this.meshes = meshes.map(([g, m, shadow, tinted]) => { const i = new THREE.InstancedMesh(g, m, max); i.castShadow = !!shadow; i.receiveShadow = true; i.frustumCulled = false; i.count = 0; i.userData.tinted = tinted; return i; });
    this.size = 60; this.cells = new Map();
    for (const it of items) { const k = `${Math.floor(it.x / this.size)},${Math.floor(it.z / this.size)}`; this.cells.has(k) ? this.cells.get(k).push(it) : this.cells.set(k, [it]); }
  }
  update(x, z) {
    let n = 0; const R = this.radius, r = Math.ceil(R / this.size), cx = Math.floor(x / this.size), cz = Math.floor(z / this.size), found = [];
    for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) for (const it of this.cells.get(`${cx + i},${cz + j}`) ?? []) {
      const d = Math.hypot(it.x - x, it.z - z); if (d < R && d >= this.inner) found.push([d, it]);
    }
    if (found.length > this.max) found.sort((a, b) => a[0] - b[0]);
    for (const [, it] of found) {
      if (n >= this.max) break;
      const s = it.s ?? 1; M.compose(P.set(it.x, it.y ?? WALK, it.z), Q.setFromAxisAngle(UP, -(it.dir ?? 0)), S.set(s, s * (it.sy ?? 1), s));
      for (const m of this.meshes) { m.setMatrixAt(n, M); if (m.userData.tinted) m.setColorAt(n, C.set(it.c)); } n++;
    }
    for (const m of this.meshes) { m.count = n; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  }
  around(x, z, r) {
    const out = [], a = Math.floor(x / this.size), b = Math.floor(z / this.size);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const it of this.cells.get(`${a + i},${b + j}`) ?? []) if (Math.abs(it.x - x) < r && Math.abs(it.z - z) < r) out.push(it);
    return out;
  }
}

export class Street {
  constructor(map, scene) {
    this.map = map; this.group = new THREE.Group(); scene.add(this.group);
    const rand = rng(41), plain = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .7 }), shiny = this.shiny = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .35, metalness: .15, clearcoat: .8, clearcoatRoughness: .08 });
    const glow = this.glow = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .4, emissive: 0xffffff, emissiveIntensity: .25 });
    glow.onBeforeCompile = s => { s.uniforms.uNight = shared.uNight; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= diffuseColor.rgb * (1. + uNight * 9.);'); };

    // Trees, in the last weeks of autumn.
    const leaf = new THREE.MeshStandardMaterial({ map: leafPicture(), alphaTest: .42, vertexColors: true, side: THREE.DoubleSide, roughness: .85 });
    leaf.onBeforeCompile = s => {
      s.uniforms.uTime = shared.uTime;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', '#include <begin_vertex>\nfloat ph = instanceMatrix[3].x + instanceMatrix[3].z; transformed += vec3(sin(uTime * 1.3 + ph + position.y), sin(uTime * 2.1 + ph + position.x * 2.) * .5, cos(uTime * 1.1 + ph)) * .035 * smoothstep(2., 6., position.y);');
      // Leaves let light through, so the side away from the sun is not black.
      s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);').replace('#include <alphatest_fragment>', 'vec2 tx = fwidth(vMapUv) * 256.; diffuseColor.a *= 1. + max(0., log2(max(tx.x, tx.y))) * .32;\n#include <alphatest_fragment>').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * .05;');
    };
    const tints = [0x5d7030, 0x6f7a33, 0xb0862c, 0xc28a2a, 0xa8571f, 0x8c3a1c, 0x7a7d34, 0x4f6430], trees = [];
    for (let i = 0; i < map.trees.length; i += 2) trees.push({ x: map.trees[i] / 10, z: map.trees[i + 1] / 10, s: .75 + rand() * .65, sy: .9 + rand() * .3, dir: rand() * 6.28, c: tints[Math.floor(rand() ** 1.2 * 8)], r: .28 });
    const fine = tree(80, 11), rough = tree(16, 5), bark = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
    this.trees = new Near(trees, 110, 500, [[fine.wood, bark, 1], [fine.leaves, leaf, 1, 1]]);
    this.woods = new Near(trees, 4000, trees.length, [[rough.wood, bark], [rough.leaves, leaf, 0, 1]], 110);

    // Parked cars, with gaps.
    const cars = [[], []];
    for (const { kind, line } of map.paint) if (kind === 4) {
      const l = measure(line);
      for (let s = 3.4; s < l.len - 3; s += 6 + rand() * .6) { if (rand() < .3) continue; const p = along(l, s); cars[rand() < .5 ? 1 : 0].push({ x: p.x, z: p.z, y: 0, dir: p.dir + (rand() - .5) * .03, c: PAINTS[Math.floor(rand() * PAINTS.length)], r: 1 }); }
    }
    this.cars = cars.map((c, i) => new Near(c, 230, 160, [[car(i), shiny, 1, 1], [carLights(i), plain]]));

    // Lamps, on alternate sides.
    const lamps = [];
    for (const e of map.edges) for (let s = 14, k = 0; s < e.len - 8; s += 27, k++) {
      const p = along(e, s), side = k % 2 ? 1 : -1, off = (side > 0 ? e.R : e.L) + .55, x = p.x - Math.sin(p.dir) * off * side, z = p.z + Math.cos(p.dir) * off * side;
      if (map.inside(x, z) && !map.isRoad(x, z) && !map.walls.near(x, z, .6).length) lamps.push({ x, z, dir: p.dir - side * Math.PI / 2, r: .16 });
    }
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(15, 15).rotateX(-Math.PI / 2).translate(2.4, .04, 0));
    this.poolMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -16, uniforms: { uNight: shared.uNight },
      vertexShader: 'varying vec2 p; void main(){ p = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }',
      fragmentShader: 'varying vec2 p; uniform float uNight; void main(){ float d = max(0., 1. - length(p)); gl_FragColor = vec4(vec3(1., .74, .45) * d * sqrt(d) * uNight * .42, 1.); }' });
    this.lamps = new Near(lamps, 300, 420, [[merge([tube([0, 0, 0], [0, 7.4, 0], .085, 0x3d4344, .05, 8), tube([0, 0, 0], [0, .7, 0], .14, 0x3d4344, .1, 8), tube([0, 7.3, 0], [2.2, 7.75, 0], .04, 0x3d4344, .03, 6), box(.62, .09, .24, 2.35, 7.76, 0, 0x3d4344)]), plain, 1], [box(.5, .03, .18, 2.35, 7.7, 0, 0xffe2b0), glow], [pool.geometry, this.poolMat]]);

    // Bike docks.
    const docks = [], spare = [];
    for (const d of map.docks) {
      const n = Math.min(d.n, 19);
      for (let i = 0; i < n; i++) { const o = (i - n / 2) * .78, x = d.x + Math.cos(d.dir) * o, z = d.z + Math.sin(d.dir) * o; docks.push({ x, z, dir: d.dir + Math.PI / 2, r: .3 }); if (rand() < .6) spare.push({ x: x - Math.sin(d.dir) * -.72, z: z - Math.cos(d.dir) * .72, dir: d.dir + Math.PI * 1.5, r: .3 }); }
    }
    this.docks = new Near(docks, 140, 200, [[merge([box(.32, .07, .74, 0, .035, 0, 0x54585b), box(.16, .78, .2, .05, .42, 0, 0x7d8488), box(.17, .1, .21, .05, .84, 0, 0x2e6fa3)]), plain, 1]]);
    const w = wheel(), whole = merge([bikeFrame(), w.clone().translate(.58, .34, 0), w.clone().translate(-.55, .34, 0), bars().translate(.42, 1, 0)]);
    this.spare = new Near(spare, 120, 140, [[whole, plain, 1]]);
    this.near = [this.trees, this.woods, ...this.cars, this.lamps, this.docks, this.spare];
    for (const n of this.near) this.group.add(...n.meshes);

    this.signals(plain); this.signs(); this.subway(plain); this.bridge(plain); this.train(plain);
    this.last = new THREE.Vector3(1e9, 0, 0);
  }

  signals(plain) {
    const list = this.map.signals, pole = merge([tube([0, 0, 0], [0, 5.9, 0], .1, 0x4a4f50, .075, 8), tube([0, 5.6, 0], [0, 6, -4.6], .06, 0x4a4f50, .04, 6), box(.24, .98, .32, -.02, 5.45, -4.3, 0x1c1d1a), box(.24, .98, .32, -.16, 3.1, 0, 0x1c1d1a)]);
    const dot = new THREE.CircleGeometry(.105, 14).rotateY(-Math.PI / 2);
    this.poles = new THREE.InstancedMesh(pole, plain, list.length); this.poles.castShadow = true;
    this.lights = new THREE.InstancedMesh(dot, new THREE.MeshBasicMaterial({ toneMapped: false }), list.length * 6);
    const p = new THREE.Vector3();
    list.forEach((s, i) => { // the pole stands on the right of the stop line, its arm reaches over the lane
      s.px = s.x - Math.sin(s.dir) * (s.side + .5); s.pz = s.z + Math.cos(s.dir) * (s.side + .5); s.r = .2;
      M.compose(P.set(s.px, WALK, s.pz), Q.setFromAxisAngle(UP, -s.dir), S.set(1, 1, 1)); this.poles.setMatrixAt(i, M);
      for (let k = 0; k < 6; k++) { p.set(k < 3 ? -.15 : -.29, (k < 3 ? 5.45 : 3.1) + .31 - (k % 3) * .31, k < 3 ? -4.3 : 0).applyMatrix4(M); this.lights.setMatrixAt(i * 6 + k, new THREE.Matrix4().compose(p, Q, S)); }
    });
    this.poles.frustumCulled = this.lights.frustumCulled = false; this.group.add(this.poles, this.lights); this.shown = -1; this.light(0);
  }
  /** 0 green, 1 yellow, 2 red. */
  colour(phase, group, t) { const c = (t + group * 7 + phase * 21) % 42; return c < 16 ? 0 : c < 19 ? 1 : 2; }
  light(t) {
    if (Math.floor(t * 4) === this.shown) return; this.shown = Math.floor(t * 4);
    const on = [0x27ff9a, 0xffb52e, 0xff3a2a], off = [0x062014, 0x241a05, 0x240605];
    this.map.signals.forEach((s, i) => { const c = this.colour(s.phase, s.group, t); s.now = c; for (let k = 0; k < 6; k++) { const j = 2 - k % 3; this.lights.setColorAt(i * 6 + k, C.set((j === c ? on : off)[j])); } });
    this.lights.instanceColor.needsUpdate = true;
  }

  /** Green signs with the name of the street you are about to cross. */
  signs() {
    const { map } = this, cross = s => {
      const e = map.edges[s.edge], end = s.fwd ? e.b : e.a, seen = new Set([end]); let ring = [end];
      for (let k = 0; k < 3; k++) { const next = []; for (const n of ring) for (const i of map.at[n]) { const o = map.edges[i]; if (o.name && o.name !== e.name) return o.name; if (o.len < 30) for (const m of [o.a, o.b]) if (!seen.has(m)) { seen.add(m); next.push(m); } } ring = next; }
      return '';
    };
    const used = map.signals.map(cross), names = [...new Set(used)].filter(Boolean), c = document.createElement('canvas'), g = c.getContext('2d'), W = 512, H = 80;
    c.width = W * 2; c.height = H * Math.ceil(names.length / 2); g.font = '600 46px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    names.forEach((n, i) => { const x = i % 2 * W, y = Math.floor(i / 2) * H; g.fillStyle = '#0e5c39'; g.fillRect(x, y, W, H); g.strokeStyle = g.fillStyle = '#eef2ee'; g.lineWidth = 4; g.strokeRect(x + 5, y + 5, W - 10, H - 10); g.fillText(n, x + W / 2, y + H / 2 + 3, W - 36); });
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; const p = [], u = [], v = new THREE.Vector3();
    map.signals.forEach((s, i) => {
      const k = names.indexOf(used[i]); if (k < 0) return; const u0 = k % 2 / 2, v1 = 1 - Math.floor(k / 2) * H / c.height, v0 = v1 - H / c.height;
      M.compose(P.set(s.px, WALK, s.pz), Q.setFromAxisAngle(UP, -s.dir), S.set(1, 1, 1));
      const q = [[-2.9, 5.2, u0, v0], [-.8, 5.2, u0 + .5, v0], [-.8, 5.53, u0 + .5, v1], [-2.9, 5.53, u0, v1]];
      for (const j of [0, 1, 2, 0, 2, 3]) { v.set(-.12, q[j][1], q[j][0]).applyMatrix4(M); p.push(v.x, v.y, v.z); u.push(q[j][2], q[j][3]); }
      for (const j of [0, 2, 1, 0, 3, 2]) { v.set(-.08, q[j][1], q[j][0]).applyMatrix4(M); p.push(v.x, v.y, v.z); u.push(2 * u0 + .5 - q[j][2], q[j][3]); } // and again for those coming the other way
    });
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); geo.computeVertexNormals();
    this.group.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: t, roughness: .5, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: .08 })));
  }

  subway(plain) {
    const c = document.createElement('canvas'); c.width = 512; c.height = 96; const g = c.getContext('2d');
    g.fillStyle = '#a3222b'; g.fillRect(0, 0, 512, 96); g.fillStyle = '#fff'; g.font = '700 54px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('SUBWAY', 256, 52);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const sign = new THREE.MeshStandardMaterial({ map: t, roughness: .5 });
    const glass = new THREE.MeshPhysicalMaterial({ color: 0x9fb4b8, roughness: .05, transparent: true, opacity: .35, side: THREE.DoubleSide });
    const frame = merge([box(4.6, .16, 2.5, 0, 2.75, 0, 0x33383a), ...[-2.2, 2.2].flatMap(x => [-1.15, 1.15].map(z => box(.1, 2.7, .1, x, 1.35, z, 0x33383a))), box(4.4, .03, 2.2, 0, .02, 0, 0x101112), ...[0, 1, 2, 3, 4, 5].map(i => box(.4, .05, 2.1, -1.9 + i * .42, .05 - i * .004, 0, 0x77746e))]);
    for (const [x, z] of this.map.stops) {
      const n = this.map.nearest(x, z), o = new THREE.Group(); o.position.set(x, WALK, z); o.rotation.y = -(n?.dir ?? 0);
      const f = new THREE.Mesh(frame, plain); f.castShadow = true; o.add(f);
      for (const z of [-1.15, 1.15]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(4.3, 2.3), glass); p.position.set(0, 1.3, z); o.add(p); const s = new THREE.Mesh(new THREE.PlaneGeometry(2.2, .41), sign); s.position.set(0, 2.95, z * 1.1); if (z < 0) s.rotation.y = Math.PI; o.add(s); }
      this.group.add(o);
    }
  }

  /** The four granite towers in the middle of the Longfellow Bridge, that gave it its nickname. */
  bridge(plain) {
    const own = this.map.edges.filter(e => e.name === 'Longfellow Bridge'); if (!own.length || !this.map.tracks.length) return;
    const l = this.map.tracks.map(measure).sort((a, b) => b.len - a.len)[0], on = []; const river = this.map.decks.flat();
    for (let s = 0; s < l.len; s += 5) { const p = along(l, s); if (river.some(([x, z]) => Math.hypot(x - p.x, z - p.z) < 26)) on.push(s); }
    const mid = (on[0] + on[on.length - 1]) / 2, stone = 0xa9a294, g = merge([tube([0, WATER - 1, 0], [0, 6.5, 0], 3.1, stone, 2.7, 20), tube([0, 6.5, 0], [0, 7.2, 0], 3.2, stone, 3.2, 20), tube([0, 7.2, 0], [0, 12, 0], 2.4, stone, 2.2, 20), tube([0, 12, 0], [0, 12.6, 0], 2.7, stone, 2.7, 20), ball(2.35, 0, 12.5, 0, 0x8d8678, 1, .85, 1, 22), tube([0, 14, 0], [0, 16, 0], .3, stone, .05, 8), ...[0, 1, 2, 3, 4, 5].map(i => box(.5, 2.4, .3, 0, 9.6, 2.22, 0x2a2b2c).rotateY(i * Math.PI / 3))]);
    for (const s of [mid - 29, mid + 29]) { const p = along(l, s); for (const side of [-1, 1]) {
      // Out to the railing on this side, and just past it.
      let off = 6; while (off < 24 && !this.map.walls.near(p.x - Math.sin(p.dir) * off * side, p.z + Math.cos(p.dir) * off * side, 1).some(w => Math.min(Math.hypot(w.ax - (p.x - Math.sin(p.dir) * off * side), w.az - (p.z + Math.cos(p.dir) * off * side)), 99) < 40)) off += .5;
      const m = new THREE.Mesh(g, plain); m.position.set(p.x - Math.sin(p.dir) * (off + 3) * side, 0, p.z + Math.cos(p.dir) * (off + 3) * side); m.castShadow = true; this.group.add(m);
    } }
  }

  /** Red trains over the river, out of the tunnel and back. */
  train(plain) {
    this.runs = [];
    const steel = new THREE.MeshStandardMaterial({ color: 0x6d6863, roughness: .4, metalness: .7 }), bed = new THREE.MeshStandardMaterial({ color: 0x57524c, roughness: 1 });
    const g = merge([box(20, 2.6, 2.9, 0, 2.1, 0, 0xb9bcbe), box(20.04, .55, 2.94, 0, 1.15, 0, 0xa8242c), box(20.02, .22, 2.93, 0, 3.05, 0, 0xa8242c), box(19, .85, 2.95, 0, 2.3, 0, 0x14181b), ...[-6.5, 0, 6.5].map(x => box(1.5, 2.05, 2.97, x, 1.95, 0, 0xc9cccd)), box(20.06, 1, 2.2, 0, 2.3, 0, 0x14181b), box(18, .5, 2.2, 0, .55, 0, 0x26282a)]);
    this.map.tracks.map(measure).filter(l => l.len > 200).forEach((l, i) => {
      for (const o of [-.75, .75, 0]) {
        const shape = []; for (let s = 0; s <= l.len; s += 6) { const p = along(l, s); shape.push(new THREE.Vector3(p.x - Math.sin(p.dir) * o, o ? WALK + .1 : WALK + .02, p.z + Math.cos(p.dir) * o)); }
        const w = o ? .05 : 1.4, v = [], id = []; shape.forEach((p, k) => { const q = shape[Math.min(k + 1, shape.length - 1)], r = shape[Math.max(0, k - 1)], d = Math.hypot(q.x - r.x, q.z - r.z), nx = -(q.z - r.z) / d * w, nz = (q.x - r.x) / d * w; v.push(p.x - nx, p.y, p.z - nz, p.x + nx, p.y, p.z + nz); if (k) id.push(k * 2 - 2, k * 2 - 1, k * 2, k * 2 - 1, k * 2 + 1, k * 2); });
        const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); b.setIndex(id); b.computeVertexNormals(); const m = new THREE.Mesh(b, o ? steel : bed); m.receiveShadow = true; this.group.add(m);
      }
      const cars = [0, 1, 2, 3].map(() => { const m = new THREE.Mesh(g, plain); m.castShadow = true; this.group.add(m); return m; }); this.runs.push({ l, cars, t: i * 40 });
    });
  }

  update(p, t, dt, force) {
    this.light(t);
    if (force || Math.hypot(p.x - this.last.x, p.z - this.last.z) > 12) { this.last.copy(p); for (const n of this.near) n.update(p.x, p.z); }
    for (const r of this.runs) {
      r.t += dt; const s = r.t % 95 * 13 - 90;
      r.cars.forEach((m, i) => { const a = s - i * 20.6; m.visible = a > 10 && a < r.l.len - 10; if (m.visible) { const q = along(r.l, a); m.position.set(q.x, WALK + .1, q.z); m.rotation.y = -q.dir; } });
    }
  }
  /** Round things to bump into. */
  solids(x, z) {
    const out = [...this.trees.around(x, z, 3), ...this.lamps.around(x, z, 3), ...this.docks.around(x, z, 3)];
    for (const s of this.map.signals) if (Math.abs(s.px - x) < 3 && Math.abs(s.pz - z) < 3) out.push({ x: s.px, z: s.pz, r: .15 });
    for (const c of this.cars.flatMap(n => n.around(x, z, 5))) for (const o of [-1.35, 0, 1.35]) out.push({ x: c.x + Math.cos(c.dir) * o, z: c.z + Math.sin(c.dir) * o, r: .92 });
    return out;
  }
}
