// Buildings made by hand, where the records know only an outline: MIT's best known ones.
import * as THREE from 'three';
import { Heap, flat } from './city.js';
import { box, merge, tube, ball, tint } from './shapes.js';

const PLAIN = [0, 0, 0, 1], NONE = [-1, 0, 0, 1], C = new THREE.Color();
const BRICK = 0xa35a3a, METAL = 0x9ea5aa, YELLOW = 0xe0a92e, WHITE = 0xe9e7e1, STONE = 0xc9c2b2;

export function landmarks(map, facade) {
  const out = new THREE.Group(), heap = new Heap(['cell', 4], ['look', 4]), solid = [], metal = [], glass = [];
  const ctx = { map, heap, solid, metal, glass, out };
  stata(ctx); porticos(ctx); green(ctx); kresge(ctx); chapel(ctx); medialab(ctx);
  const add = (g, m) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; o.matrixAutoUpdate = false; out.add(o); };
  const w = heap.mesh(facade); w.castShadow = w.receiveShadow = true; out.add(w);
  add(merge(solid), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8, side: THREE.DoubleSide }));
  add(merge(metal), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .36, metalness: .85, envMapIntensity: 1.25, side: THREE.DoubleSide }));
  add(merge(glass), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .07, metalness: .35, envMapIntensity: 1.4, side: THREE.DoubleSide }));
  return out;
}

/** A block with windows. Its top may lean, turn and shrink; walls stay flat enough for that. */
function block(heap, ring, y0, y1, { style = 1, colour = BRICK, roof = 0x8d8c88, lean = [0, 0], turn = 0, shrink = 1, floor = 3.8, bay = 3, blind = [], seed = 5 } = {}) {
  let area = 0; ring.forEach(([x, z], i) => { const [p, q] = ring[(i + 1) % ring.length]; area += x * q - p * z; }); const r = area > 0 ? ring : [...ring].reverse();
  const cx = r.reduce((s, p) => s + p[0], 0) / r.length, cz = r.reduce((s, p) => s + p[1], 0) / r.length, co = Math.cos(turn) * shrink, si = Math.sin(turn) * shrink, floors = Math.max(1, Math.round((y1 - y0) / floor)), fh = (y1 - y0) / floors, lift = y0 > 1 ? 1 : 0;
  const up = ([x, z]) => [cx + (x - cx) * co - (z - cz) * si + lean[0], cz + (x - cx) * si + (z - cz) * co + lean[1]], col = new THREE.Color(colour), top = new THREE.Color(roof);
  r.forEach((a, i) => {
    const b = r[(i + 1) % r.length], A = up(a), B = up(b), d = Math.hypot(b[0] - a[0], b[1] - a[1]); if (d < .05) return;
    const n = new THREE.Vector3(a[0] - b[0], 0, a[1] - b[1]).cross(new THREE.Vector3(A[0] - a[0], y1 - y0, A[1] - a[1])).normalize(), k = d < 1.5 || blind.includes(area > 0 ? i : r.length - 1 - i) ? 0 : Math.max(1, Math.round(d / bay)), w = k ? d / k : 0, look = [style, seed, lift, 0];
    if (n.x * (b[1] - a[1]) - n.z * (b[0] - a[0]) < 0) n.negate();
    heap.quad(heap.v(b[0], y0, b[1], ...n, col, [k, 0, w, fh], look), heap.v(a[0], y0, a[1], ...n, col, [0, 0, w, fh], look), heap.v(A[0], y1, A[1], ...n, col, [0, floors, w, fh], look), heap.v(B[0], y1, B[1], ...n, col, [k, floors, w, fh], look));
  });
  for (const [f, y, c, s] of [[r.map(up), y1, top, 1], ...(lift ? [[r, y0, col, -1]] : [])]) { const { pts, tri } = flat([f]), at = heap.count; for (const [x, z] of pts) heap.v(x, y, z, 0, s, 0, c, PLAIN, NONE); for (const t of tri) heap.i.push(...(s > 0 ? t : [t[2], t[1], t[0]]).map(i => at + i)); }
}
/** A rectangle's corners: middle, size, angle. */
const rect = (x, z, w, d, a = 0) => [[-w, -d], [w, -d], [w, d], [-w, d]].map(([u, v]) => [x + (Math.cos(a) * u - Math.sin(a) * v) / 2, z + (Math.sin(a) * u + Math.cos(a) * v) / 2]);

/** A swelling, leaning, turning skin through a stack of rounded squares. */
function skin(x, z, w, d, y0, y1, a, colour, { swell = .15, lean = [0, 0], turn = 0, round = 3, top = 1, cap = true } = {}) {
  const N = 36, L = 14, p = [], id = [], at = (i, k) => {
    const t = i / N * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), e = 2 / round, g = (1 + swell * Math.sin(k * Math.PI)) * (1 + (top - 1) * k), u = Math.sign(c) * Math.abs(c) ** e * w / 2 * g, v = Math.sign(s) * Math.abs(s) ** e * d / 2 * g, q = a + turn * k;
    return [x + Math.cos(q) * u - Math.sin(q) * v + lean[0] * k * k, y0 + (y1 - y0) * k, z + Math.sin(q) * u + Math.cos(q) * v + lean[1] * k * k];
  };
  for (let k = 0; k <= L; k++) for (let i = 0; i < N; i++) p.push(...at(i, k / L));
  for (let k = 0; k < L; k++) for (let i = 0; i < N; i++) { const j = (i + 1) % N, m = k * N; id.push(m + i, m + N + i, m + j, m + j, m + N + i, m + N + j); }
  if (cap) { const c = p.length / 3, q = at(0, 1), o = at(N / 2, 1); p.push((q[0] + o[0]) / 2, y1 + .4, (q[2] + o[2]) / 2); for (let i = 0; i < N; i++) id.push(L * N + i, c, L * N + (i + 1) % N); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(id); g.computeVertexNormals(); const flat_ = tint(g, colour);
  if (colour === METAL) { const c = flat_.attributes.color; for (let i = 0; i < c.count; i++) { const f = Math.floor(i / 6), v = .84 + .28 * ((Math.sin(f * 127.1 + x) * 43758.5) % 1 + 1) % 1 * .9; c.setXYZ(i, c.getX(i) * v, c.getY(i) * v, c.getZ(i) * v); } } // sheet by sheet
  return { g: flat_, at };
}

/** The Stata Center: brick towers that lean on each other, with bright metal, yellow and white rooms spilling out between. */
function stata({ map, heap, solid, metal, glass }) {
  const own = map.buildings.filter(b => b.x === 1 && b.r[0].some(([x, z]) => Math.abs(x + 365) < 75 && Math.abs(z - 95) < 80)).sort((a, b) => b.r[0].length - a.r[0].length)[0]; if (!own) return;
  const V = -.507; // the way Vassar Street runs
  block(heap, own.r[0], 0, 8.2, { colour: 0xa8623f, roof: 0xa9a59b, floor: 4.1, bay: 3.6, seed: 31 });
  const tower = (x, z, w, d, y0, y1, a, o) => block(heap, rect(x, z, w, d, V + a), y0, y1, { floor: 4, ...o });
  // Low and middle rooms.
  tower(-372, 100, 58, 34, 8.2, 13, .1, { style: 4, colour: WHITE, seed: 12 }); tower(-344, 116, 22, 26, 8.2, 17, -.15, { colour: 0xbd7148, seed: 8, lean: [1.2, 0] });
  // The Gates tower, to the west.
  tower(-411, 90, 20, 23, 8.2, 38, .06, { colour: BRICK, lean: [2.4, -1.2], turn: .05, seed: 3 }); tower(-398, 101, 17, 16, 8.2, 31, -.18, { colour: 0xc07a50, lean: [-1.6, 1.8], turn: -.07, seed: 21 }); tower(-399, 82, 14, 14, 8.2, 26, .3, { style: 5, colour: METAL, lean: [1, -1.8], seed: 44 });
  // The Dreyfoos tower, to the east.
  tower(-326, 66, 21, 25, 8.2, 41, -.08, { colour: BRICK, lean: [-2.6, -1], turn: -.06, seed: 17 }); tower(-338, 78, 18, 17, 8.2, 33, .2, { colour: 0xc27c52, lean: [1.8, 2.2], turn: .08, seed: 29 }); tower(-316, 82, 13, 15, 8.2, 27, .35, { style: 4, colour: WHITE, lean: [1.4, .6], seed: 9 });
  // The yellow one and the white one, each askew.
  solid.push(...[[-360, 62, 9, 9, 8.2, 25, .35, YELLOW, [-1.8, -1.6]], [-386, 73, 8, 9, 8.2, 21, -.3, WHITE, [1.6, -1.8]], [-352, 88, 8, 8, 13, 24, .5, 0xc2452f, [1, 1]]].map(([x, z, w, d, y0, y1, a, c, lean]) => skin(x, z, w, d, y0, y1, V + a, c, { swell: 0, round: 14, lean, turn: .12, top: 1.12 }).g));
  // Bright metal: a helmet, a nose, a rolled sheet over the street, drums on the roofs.
  const bright = [[-374, 66, 15, 12, 7, 27, .1, .24, [1.8, -2.6], .3, .7], [-346, 55, 14, 11, 6, 22, -.25, .3, [-1.6, -3], -.35, .75], [-420, 84, 9, 15, 8, 30, 0, .16, [-2.4, 0], .16, .9], [-309, 58, 10, 14, 8, 33, .1, .18, [2.2, -1], -.2, .85], [-364, 118, 15, 13, 8, 23, .4, .28, [0, 2.6], .3, .7], [-386, 118, 10, 10, 8, 18, 0, .1, [0, 1], .4, 1.15], [-404, 92, 9, 9, 37, 43, .2, .08, [.8, 0], .3, .9], [-330, 70, 10, 9, 40, 46, .3, .1, [-1, 0], -.3, .85]];
  for (const [x, z, w, d, y0, y1, a, swell, lean, turn, top] of bright) {
    const s = skin(x, z, w, d, y0, y1, V + a, METAL, { swell, lean, turn, top, round: 3.4 }); metal.push(s.g);
    for (let k = .22; k < .85; k += 4 / (y1 - y0)) for (let i = 1; i < 36; i += 6) { // windows stand proud of the skin in frames of their own
      const p = s.at(i, k), c = s.at(i + 18, k), n = new THREE.Vector3(p[0] - c[0], 0, p[2] - c[2]).normalize(), t = Math.atan2(n.z, n.x);
      metal.push(box(1.1, 1.9, 1.9, 0, 0, 0, 0x8f969a).rotateY(-t).translate(p[0], p[1], p[2])); glass.push(box(.1, 1.6, 1.6, .56, 0, 0, 0x1d2a32).rotateY(-t).translate(p[0], p[1], p[2]));
    }
  }
  // Glass between, and a canopy over the way in from the corner of Main and Vassar.
  glass.push(...[[-363, 82, 24, 13, 8.2, 20, .05], [-352, 101, 15, 10, 13, 22, .2]].map(([x, z, w, d, y0, y1, a]) => skin(x, z, w, d, y0, y1, V + a, 0x5c7d88, { swell: 0, round: 18, lean: [1, -1], top: .82 }).g));
}

/** Columns, steps and a lettered beam before the Great Dome, and the way in at 77 Massachusetts Avenue. */
function porticos({ solid, out }) {
  const stone = 0xd0c9ba, letter = (() => { const c = document.createElement('canvas'); c.width = 2048; c.height = 96; const g = c.getContext('2d'); g.fillStyle = '#cdc6b6'; g.fillRect(0, 0, 2048, 96); g.fillStyle = '#6d675b'; g.font = '600 62px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('MASSACHVSETTS  INSTITVTE  OF  TECHNOLOGY', 1024, 50); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return new THREE.MeshStandardMaterial({ map: t, roughness: .8 }); })();
  const front = (a, b, n, y0, y1, y2, r, stepsOut, away) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L; let nx = -uz, nz = ux; if (nx * away[0] + nz * away[1] < 0) { nx = -nx; nz = -nz; }
    const dir = Math.atan2(uz, ux), mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, put = (g, s, o, y) => solid.push(g.rotateY(-dir).translate(mx + ux * s + nx * o, y, mz + uz * s + nz * o));
    const flip = Math.sin(-dir) * nx + Math.cos(-dir) * nz; void flip;
    for (let i = 0; i < n; i++) {
      const s = (i / (n - 1) - .5) * (L - r * 3.2); put(merge([tube([0, y0 + .5, 0], [0, y1 - .9, 0], r, stone, r * .84, 20), box(r * 2.7, .5, r * 2.7, 0, y0 + .25, 0, stone), box(r * 2.5, .35, r * 2.3, 0, y1 - .18, 0, stone), ...[-1, 1].map(k => tube([k * r * 1.05, y1 - .75, -r], [k * r * 1.05, y1 - .75, r], r * .42, stone, r * .42, 12)), ...[-1, 1].map(k => box(r * 1.9, .3, r * 2, 0, y1 - .5, 0, stone))]), s, 0, 0);
    }
    if (y2 > y1) { put(box(L + 1, y2 - y1, r * 3.2, 0, 0, 0, stone), 0, 0, (y1 + y2) / 2); put(box(L + 2, .5, r * 3.2 + 1.2, 0, 0, 0, stone), 0, 0, y2 - .25); }
    const st = Math.round(y0 / .3); for (let i = 0; i < st; i++) put(box(L + 1.6, .3, .42, 0, 0, 0, 0xb9b2a3), 0, r * 1.7 + (st - i - .5) * .42 * stepsOut, .15 + i * .3); put(box(L + 1.6, y0, r * 3.4 + 2, 0, 0, 0, 0xb9b2a3), 0, -1, y0 / 2);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(L, 38), Math.min(L, 38) * 96 / 2048), letter); m.position.set(mx + nx * (r * 1.6 + .04), y2 > y1 ? (y1 + y2) / 2 : y1 + 1.6, mz + nz * (r * 1.6 + .04)); m.rotation.y = Math.atan2(nx, nz); out.add(m);
  };
  front([-488.2, 338.6], [-447.9, 320.7], 10, 3.6, 17.2, 21, .82, 1, [.41, .91]);
  front([-592.6, 358.4], [-582.8, 380.4], 4, 2.4, 18.7, 18.7, .85, 1, [-.91, .41]);
}

/** The Green Building: a thin tall slab on legs, blank at the ends, with a radome on the roof. */
function green({ heap, solid, map }) {
  const r = [[-270.5, 251.2], [-239.4, 237.6], [-246, 222.4], [-277.1, 236]], a = Math.atan2(-13.6, 31.1), cx = -258.3, cz = 236.8, at = (u, v) => [cx + Math.cos(a) * u - Math.sin(a) * v, cz + Math.sin(a) * u + Math.cos(a) * v];
  const wall = 0xcdbfa9, lengths = r.map((p, i) => Math.hypot(r[(i + 1) % 4][0] - p[0], r[(i + 1) % 4][1] - p[1]));
  block(heap, r, 8.6, 84, { style: 4, colour: wall, roof: 0xdddcd6, floor: 3.95, bay: 3.8, blind: lengths.map((l, i) => l < 20 ? i : -1), seed: 61 });
  const put = (g, u, v, y = 0) => { const [x, z] = at(u, v); solid.push(g.rotateY(-a).translate(x, y, z)); };
  for (const u of [-15.4, 15.4]) { put(box(2.6, 8.8, 16, 0, 4.4, 0, wall), u, 0); const [p, q] = [at(u, -8), at(u, 8)]; map.walls.line(p, q); }
  for (const u of [-9, -3, 3, 9]) for (const v of [-7.2, 7.2]) put(box(.8, 8.7, 1, 0, 4.35, 0, wall), u, v); // open underneath: ride through
  put(box(8, 8.7, 7, 0, 4.35, 0, 0x5b6468), 0, 0); [[[-4, -3.5], [4, -3.5]], [[4, -3.5], [4, 3.5]], [[4, 3.5], [-4, 3.5]], [[-4, 3.5], [-4, -3.5]]].forEach(([p, q]) => map.walls.line(at(...p), at(...q)));
  for (const v of [-7.9, 7.9]) for (let u = -13.3; u <= 13.4; u += 3.8) put(box(.42, 75.4, .5, 0, 46.3, 0, 0xd8ccb8), u, v); // the ribs between the windows
  put(box(20, 4.2, 9, 0, 86.1, 0, 0xc4b8a4), -3, 0); put(ball(3.5, 0, 91.4, 0, 0xf4f4f0, 1, 1, 1, 28), -8, 0); put(tube([0, 88, 0], [0, 90, 0], 1.6, 0xb9b9b4), -8, 0); put(ball(1.5, 0, 86.4, 0, 0xf4f4f0, 1, 1, 1, 18), 12, 2); put(tube([0, 88, 0], [0, 99, 0], .09, 0xd0d0d0), 4, 1);
}

/** Kresge Auditorium: one eighth of a sphere, resting on three points, with glass under its edges. */
function kresge({ solid, glass }) {
  const corner = [[-726.2, 450.7], [-704.9, 496.4], [-754.2, 491.6]], cx = (corner[0][0] + corner[1][0] + corner[2][0]) / 3, cz = (corner[0][1] + corner[1][1] + corner[2][1]) / 3, R = 34.6, low = R / Math.sqrt(3), a0 = Math.atan2(corner[0][1] - cz, corner[0][0] - cx), N = 26;
  const V = [0, 1, 2].map(i => { const a = a0 + i * Math.PI * 2 / 3, h = Math.sqrt(2 / 3); return new THREE.Vector3(Math.cos(a) * h, 1 / Math.sqrt(3), Math.sin(a) * h); });
  const at = (i, j, k = 1) => { const v = V[0].clone().multiplyScalar(N - i - j).addScaledVector(V[1], i).addScaledVector(V[2], j).normalize(), y = v.y * R * k; return [cx + v.x * R * k, y - low + .5, cz + v.z * R * k]; };
  for (const [k, c] of [[1, 0x9fb3a6], [.985, 0xd9d6cc]]) { const p = []; for (let i = 0; i < N; i++) for (let j = 0; j < N - i; j++) { p.push(...at(i, j, k), ...at(i, j + 1, k), ...at(i + 1, j, k)); if (i + j < N - 1) p.push(...at(i + 1, j, k), ...at(i, j + 1, k), ...at(i + 1, j + 1, k)); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals(); solid.push(tint(g, c)); }
  const edges = [k => [k, 0], k => [N - k, k], k => [0, N - k]];
  for (const e of edges) for (let k = 0; k < N; k++) {
    const p = at(...e(k)), q = at(...e(k + 1)), i = at(...e(k), .985), j = at(...e(k + 1), .985), quad = (list, c, to) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 1, 2, 0, 2, 3].flatMap(n => list[n]), 3)); g.computeVertexNormals(); to.push(tint(g, c)); };
    quad([p, q, j, i], 0xe6e4dc, solid); if (Math.min(p[1], q[1]) < .7) continue; const m = v => [cx + (v[0] - cx) * .955, v[1] - .15, cz + (v[2] - cz) * .955], a = m(p), b = m(q);
    quad([[a[0], 0, a[2]], [b[0], 0, b[2]], b, a], 0x27343a, glass); solid.push(tube([a[0], 0, a[2]], a, .07, 0x30363a, .07, 5)); for (let y = 2.6; y < a[1]; y += 2.6) solid.push(tube([a[0], y, a[2]], [b[0], y, b[2]], .05, 0x30363a, .05, 4));
  }
}

/** The Chapel: a drum of rough brick on arches in a ring of water, with a thin metal spire. */
function chapel({ heap, solid, metal, glass }) {
  const x = -654.1, z = 458.7, r = 8.35, ring = Array.from({ length: 40 }, (_, i) => [x + Math.cos(i / 40 * Math.PI * 2) * r, z + Math.sin(i / 40 * Math.PI * 2) * r]);
  block(heap, ring, 0, 9.6, { style: 1, colour: 0x8c5540, roof: 0x77736b, blind: ring.map((_, i) => i) });
  for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6 + .1; solid.push(box(.16, 1.5, 2.2, r + .01, .8, 0, 0x2a2320).rotateY(-a).translate(x, 0, z), tube([r - .1, 1.55, 0], [r + .1, 1.55, 0], 1.1, 0x2a2320, 1.1, 18).rotateY(-a).translate(x, 0, z)); }
  glass.push(tint(new THREE.RingGeometry(r + .05, r + 1.7, 48).rotateX(-Math.PI / 2).translate(x, .16, z), 0x20343a)); solid.push(tint(new THREE.TorusGeometry(r + 1.85, .22, 6, 48).rotateX(Math.PI / 2).translate(x, .22, z), 0x9d9a92));
  solid.push(tube([x, 9.5, z], [x, 10.3, z], 1.5, 0x77736b, 1.4, 20)); for (const [a, h] of [[0, 14], [2.1, 11.6], [4.2, 12.8]]) metal.push(tube([x + Math.cos(a) * .9, 10, z + Math.sin(a) * .9], [x + Math.cos(a) * .12, 10 + h * .8, z + Math.sin(a) * .12], .2, 0xc9ccce, .04, 6));
}

/** The Media Lab: glass boxes behind screens of thin pale rods. */
function medialab({ map, out }) {
  const b = map.buildings.find(o => { const [x, z] = o.r[0][0]; return o.s === 3 && o.c === 0xe4e8e8 && Math.abs(x + 92) < 60 && Math.abs(z - 220) < 60; }); if (!b) return;
  const c = document.createElement('canvas'); c.width = 8; c.height = 64; const g = c.getContext('2d'); g.fillStyle = '#fff'; for (let y = 0; y < 64; y += 16) g.fillRect(0, y, 8, 7); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  const mat = new THREE.MeshStandardMaterial({ color: 0xe9ecec, alphaMap: t, transparent: true, roughness: .5, side: THREE.DoubleSide, depthWrite: false }), p = [], u = [], r = b.r[0];
  r.forEach((a, i) => { const q = r[(i + 1) % r.length], d = Math.hypot(q[0] - a[0], q[1] - a[1]); if (d < 9) return; const nx = (q[1] - a[1]) / d * .7, nz = -(q[0] - a[0]) / d * .7, f = i % 2 ? .1 : .32, l = i % 2 ? .62 : .95, P = k => [a[0] + (q[0] - a[0]) * k + nx, a[1] + (q[1] - a[1]) * k + nz], A = P(f), B = P(l), y0 = 9, y1 = b.h - 1;
    for (const [w, y] of [[A, y0], [B, y0], [B, y1], [A, y0], [B, y1], [A, y1]]) { p.push(w[0], y, w[1]); u.push(0, y / 1.4); } });
  const m = new THREE.BufferGeometry(); m.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); m.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); m.computeVertexNormals(); out.add(new THREE.Mesh(m, mat));
}
