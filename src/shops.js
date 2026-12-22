// Ground floors: shopfronts with their names, awnings and tables, and the doors of everything else.
import * as THREE from 'three';
import { Heap } from './city.js';
import { box, merge, tube } from './shapes.js';
import { rng } from './map.js';
import { shared } from './sky.js';
import { Near } from './street.js';

const FRAMES = [0x23272a, 0x2f3b34, 0x4a2f25, 0x1f2c3d, 0x6e6a62, 0x3a3a3c], CLOTH = [[0x7c2323, 0xe6dfcf], [0x1f4a3a, 0xe6dfcf], [0x23395c, 0xe9e6dd], [0x2b2b2d, 0x2b2b2d], [0xb5642a, 0xeee3cc], [0x6b1f2b, 0x6b1f2b], [0x2f5d50, 0x2f5d50]];
const BOARDS = [['#1d2326', '#f0ebdd'], ['#1f3d33', '#f1ead6'], ['#22324c', '#f2efe6'], ['#e9e3d3', '#26282a'], ['#5a1f22', '#f3e9d8'], ['#3b2a20', '#eadbbd'], ['#dfe2e2', '#1f2f45']], FONTS = ['600 30px Georgia, serif', '700 28px system-ui, sans-serif', '500 30px system-ui, sans-serif', 'italic 600 31px Georgia, serif'];

export class Shops {
  constructor(map, scene, facade, street) {
    this.posts = []; const { shops } = map, group = new THREE.Group(), rand = rng(77); scene.add(group);
    const W = 400, H = 50, cols = 5, c = document.createElement('canvas'), g = c.getContext('2d'); c.width = W * cols; c.height = H * Math.ceil(shops.length / cols); g.textAlign = 'center'; g.textBaseline = 'middle';
    const tiles = new Map(), tables = [], tile = (x, z) => { const k = `${Math.floor(x / 220)},${Math.floor(z / 220)}`; if (!tiles.has(k)) tiles.set(k, { solid: [], glass: new Heap(['cell', 4], ['look', 3]), p: [], u: [] }); return tiles.get(k); };
    shops.forEach(([x, z, dir, w, kind, name], i) => {
      const real = map.photo?.(x, z, dir, w) >= .85; // a photo shows the front as it is; only the tables are added
      const t = tile(x, z), y = map.level(x + Math.cos(dir) * 1.5, z + Math.sin(dir) * 1.5), r = k => Math.floor(rand() * k), a = Math.PI / 2 - dir, frame = FRAMES[r(6)], food = kind < 3;
      // In the shop's own frame x runs along the wall, y up, z out into the street.
      const at = (u, v, o) => [x + Math.cos(a) * u + Math.sin(a) * o, y + v, z - Math.sin(a) * u + Math.cos(a) * o], put = q => real || t.solid.push(q.rotateY(a).translate(x, y, z));
      const top = 3.05, deep = .2, dw = kind === 4 ? 2 : 1.1, du = kind === 4 || w < 5 ? 0 : (r(2) ? 1 : -1) * (w / 2 - dw / 2 - .26), n = new THREE.Vector3(Math.sin(a), 0, Math.cos(a)), white = new THREE.Color(0x3a3d3f);
      const pane = (u0, u1, v0) => { if (real) return; const k = Math.max(1, Math.round((u1 - u0) / 1.9)), s = [6, i % 97 + 1, 0], e = [(u1 - u0) / k, top - v0], q = (u, v, cu, cv) => t.glass.v(...at(u, v, deep), n.x, 0, n.z, white, [cu, cv, ...e], s); t.glass.quad(q(u0, v0, k, 0), q(u1, v0, 0, 0), q(u1, top, 0, .999), q(u0, top, k, .999)); };
      const L = -w / 2 + .22, R = w / 2 - .22, d0 = du - dw / 2, d1 = du + dw / 2, sill = kind === 4 ? .08 : .5;
      for (const [p, q] of [[L, d0], [d1, R]]) if (q - p > .3) { pane(p, q, sill); put(box(q - p, sill, deep + .1, (p + q) / 2, sill / 2, deep / 2, frame)); }
      pane(d0, d1, .06); for (const u of [d0, d1, ...(kind === 4 ? [du] : [])]) put(box(.09, top, .12, u, top / 2, deep, frame)); put(box(dw, .08, .12, du, 2.3, deep, frame)); put(box(.04, .5, .07, du + (kind === 4 ? .12 : dw / 2 - .16), 1.1, deep + .07, 0xb9b4a6));
      for (const s of [-1, 1]) put(box(.24, 3.75, deep + .14, s * (w / 2 - .12), 1.875, deep / 2 + .04, frame));
      put(box(w, .72, deep + .1, 0, 3.41, deep / 2, frame)); put(box(w + .16, .09, deep + .28, 0, 3.8, deep / 2 + .06, frame));
      if (!real) {
      // The name, painted on a board.
      const [back, ink] = BOARDS[r(7)], cx = i % cols * W, cy = Math.floor(i / cols) * H; g.fillStyle = back; g.fillRect(cx, cy, W, H); g.fillStyle = ink; g.font = FONTS[r(4)]; g.fillText(name, cx + W / 2, cy + H / 2 + 2, W - 24);
      const sw = Math.min(w - .3, 4.8), sh = sw / 8, u0 = cx / c.width, u1 = (cx + W) / c.width, v1 = 1 - cy / c.height, v0 = 1 - (cy + H) / c.height, m = kind === 4 ? 3.32 : 3.41, f = kind === 4 ? 1.84 : deep + .07,  q = [[-sw / 2, m - sh / 2, u0, v0], [sw / 2, m - sh / 2, u1, v0], [sw / 2, m + sh / 2, u1, v1], [-sw / 2, m + sh / 2, u0, v1]];
      for (const j of [0, 1, 2, 0, 2, 3]) { t.p.push(...at(q[j][0], q[j][1], f)); t.u.push(q[j][2], q[j][3]); }
      if (kind === 4) { put(box(w * .8, .14, 1.7, 0, 2.95, .95, 0x3c4043)); put(box(sw, sh, .06, 0, m, 1.8, 0x3c4043)); return; } // its name stands on the canopy
      if (food ? rand() < .7 : rand() < .2) { // cloth, in stripes, under the board
        const [c0, c1] = CLOTH[r(7)], k = Math.max(4, Math.round(w / .45)), b = w / k, run = 1.15, drop = .62, tilt = Math.atan2(drop, run), long = Math.hypot(run, drop);
        for (let j = 0; j < k; j++) { const u = -w / 2 + (j + .5) * b, h = j % 2 ? c1 : c0; put(box(b, .025, long, 0, 0, 0, h).rotateX(tilt).translate(u, 3.0 - drop / 2, deep + run / 2)); put(box(b, .2, .02, u, 3.0 - drop - .1, deep + run, h)); }
      }
      }
      if (food && kind < 2 && w > 5) for (const u of du > 0 ? [-w / 2 + 1.2, -w / 2 + 3.2] : [w / 2 - 1.2, w / 2 - 3.2]) { // tables, where the sidewalk is wide enough to leave a way past
        const [X, , Z] = at(u, 0, 1.15); let room = true; for (const o of [1.9, 2.8, 3.6]) { const [px, , pz] = at(u, 0, o); if (map.isRoad(px, pz)) room = false; } if (!room || map.walls.near(X, Z, .7).some(s => Math.hypot(...[0, 1].map(k => [s.ax, s.az][k] + ([s.bx, s.bz][k] - [s.ax, s.az][k]) * Math.max(0, Math.min(1, ((X - s.ax) * (s.bx - s.ax) + (Z - s.az) * (s.bz - s.az)) / ((s.bx - s.ax) ** 2 + (s.bz - s.az) ** 2 || 1))) - [X, Z][k])) < .65)) continue;
        tables.push({ x: X, z: Z, y, dir: dir + Math.PI / 2 }); this.posts.push({ x: X, z: Z, y, r: .55 });
      }
    });
    const paint = new THREE.CanvasTexture(c); paint.colorSpace = THREE.SRGBColorSpace; paint.anisotropy = 8;
    const board = new THREE.MeshStandardMaterial({ map: paint, roughness: .6, emissive: 0xffffff, emissiveMap: paint, emissiveIntensity: 1 }), plain = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .62 });
    board.onBeforeCompile = s => { s.uniforms.uNight = shared.uNight; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= .04 + uNight * .8;'); };
    for (const t of tiles.values()) {
      if (!t.solid.length) continue;
      const s = new THREE.Mesh(merge(t.solid), plain), w = t.glass.mesh(facade), b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.Float32BufferAttribute(t.p, 3)); b.setAttribute('uv', new THREE.Float32BufferAttribute(t.u, 2)); b.computeVertexNormals();
      s.castShadow = s.receiveShadow = w.receiveShadow = true; for (const m of [s, w, new THREE.Mesh(b, board)]) { m.matrixAutoUpdate = false; group.add(m); }
    }

    const doors = [[], []], tones = [0x5b2420, 0x27382f, 0x22324a, 0x2a2a2c, 0x6b4a2c, 0x8a2f28, 0x3e5a63, 0xd8d2c4];
    for (let i = 0; i < map.doors.length; i += 4) { const [x, z, d, k] = map.doors.slice(i, i + 4), X = x / 20, Z = z / 20, dir = d / 100; if (map.photo?.(X, Z, dir, 1.4) >= .85) continue; doors[k].push({ x: X, z: Z, dir, y: map.level(X + Math.cos(dir), Z + Math.sin(dir)), c: tones[Math.floor(rand() * 8)] }); }
    // Doors face +x. The leaf takes the colour of the house; the rest is the same everywhere.
    const trim = 0xddd8cc, step = 0x9a968d, leaf = box(.1, 2.05, .92, .06, 1.57, 0, 0xffffff), house = merge([box(.12, .14, 1.24, .07, 2.68, 0, trim), ...[-1, 1].map(s => box(.12, 2.12, .13, .07, 1.6, s * .55, trim)), box(.03, .3, .7, .125, 2.33, 0, 0x26323a), box(.05, .05, .05, .15, 1.5, .34, 0xb89a4c),
      ...[0, 1, 2].map(i => box(1.05 - i * .3, .18, 1.5, (1.05 - i * .3) / 2, .09 + i * .18, 0, step)), box(.75, .07, 1.5, .37, 2.86, 0, 0x55534f), ...[-1, 1].flatMap(s => [tube([.95, .1, s * .7], [.95, 1.05, s * .7], .018, 0x26282a, .018, 6), tube([.95, 1.05, s * .7], [.06, 1.5, s * .7], .018, 0x26282a, .018, 6)])]);
    const big = merge([box(.12, 2.75, .12, .08, 1.375, -1.25, 0x2a2e30), box(.12, 2.75, .12, .08, 1.375, 1.25, 0x2a2e30), box(.12, .12, 2.6, .08, 2.7, 0, 0x2a2e30), box(.1, .09, 2.5, .08, 2.2, 0, 0x2a2e30), box(.1, 2.7, .08, .08, 1.35, 0, 0x2a2e30), box(1.5, .13, 3.1, .75, 2.95, 0, 0x54595c), ...[-1, 1].map(s => box(.05, .7, .04, .19, 1.15, s * .14, 0xc4c2ba))]);
    const pane = merge([box(.04, 2.65, 2.45, .05, 1.34, 0, 0x1b262b)]), glass = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .06, metalness: .4, envMapIntensity: 1.3 });
    this.near = [new Near(doors[0], 130, 260, [[house, plain, 1], [leaf, plain, 0, 1]]), new Near(doors[1], 240, 200, [[big, plain, 1], [pane, glass]])];
    const chair = s => [box(.4, .04, .4, s * .72, .45, 0, 0x7a5636), box(.04, .42, .4, s * .92, .68, 0, 0x7a5636), ...[-1, 1].flatMap(k => [.56, .9].map(o => tube([s * o, 0, k * .17], [s * o, .45, k * .17], .014, 0x2c2e30, .014, 5)))];
    this.near.push(new Near(tables, 120, 80, [[merge([tube([0, .7, 0], [0, .74, 0], .36, 0xd8d3c8, .36, 20), tube([0, .02, 0], [0, .7, 0], .03, 0x2c2e30, .03, 8), tube([0, 0, 0], [0, .03, 0], .22, 0x2c2e30, .2, 14), ...chair(1), ...chair(-1)]), plain, 1]]));
    for (const q of this.near) for (const m of q.meshes) group.add(m); street.near.push(...this.near); this.tables = tables;
  }
}
