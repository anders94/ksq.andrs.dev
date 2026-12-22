// Small models, made from simple solids: bike, rider, car, tree, lamp and so on. All face +x.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const col = new THREE.Color();
export function tint(g, hex) {
  if (g.index) g = g.toNonIndexed();
  col.set(hex); const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g;
}
export const merge = list => mergeGeometries(list);
export const box = (w, h, d, x, y, z, c) => tint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c);
export function tube(a, b, r, c, r2 = r, n = 10) {
  const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b), l = p.distanceTo(q), g = new THREE.CylinderGeometry(r2, r, l, n);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.clone().sub(p).normalize()));
  return tint(g.translate((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2), c);
}
export const bend = (pts, r, c, n = 24) => tint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))), n, r, 10), c);
export const ball = (r, x, y, z, c, sx = 1, sy = 1, sz = 1, n = 14) => tint(new THREE.SphereGeometry(r, n, Math.ceil(n * .7)).scale(sx, sy, sz).translate(x, y, z), c);

export function bikeFrame() {
  const blue = 0x2e6fa3, grey = 0x9ea3a6, black = 0x17181a, out = [
    tube([.42, .92, 0], [-.05, .34, 0], .038, blue), tube([-.05, .34, 0], [-.22, .86, 0], .03, blue), tube([-.05, .34, 0], [-.55, .34, .05], .018, blue), tube([-.05, .34, 0], [-.55, .34, -.05], .018, blue),
    tube([-.17, .74, 0], [-.55, .34, 0], .016, blue), tube([.4, .98, 0], [.5, .72, 0], .034, blue), tube([.47, .74, .06], [.58, .34, .06], .018, grey), tube([.47, .74, -.06], [.58, .34, -.06], .018, grey),
    tube([-.21, .84, 0], [-.25, 1.0, 0], .016, grey), ball(.13, -.27, 1.02, 0, black, 1.1, .35, .75), tube([-.05, .34, -.07], [-.05, .34, .07], .09, black, .09, 16)];
  for (const x of [-.55, .58]) out.push(tint(new THREE.TorusGeometry(.3, .012, 6, 28, 2.6).rotateZ(.35).translate(x, .4, 0).scale(1, 1, 2.6), blue));
  return merge(out);
}
export function wheel() {
  const out = [tint(new THREE.TorusGeometry(.315, .024, 8, 36), 0x141414), tint(new THREE.TorusGeometry(.288, .011, 6, 36), 0xa4a8ab), tube([0, 0, -.05], [0, 0, .05], .025, 0x888c90)];
  for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2; out.push(tube([0, 0, i % 2 ? .02 : -.02], [Math.cos(a) * .29, Math.sin(a) * .29, 0], .0022, 0xb4b8bb, .0022, 3)); }
  return merge(out);
}
/** Handlebars, basket, bell and the frame of the little screen; about the steering axis. */
export function bars() {
  const black = 0x1b1c1e, silver = 0xa7abae, out = [
    tube([-.02, -.1, 0], [-.03, .1, 0], .024, black), bend([[-.16, .13, -.33], [-.07, .14, -.22], [-.01, .115, -.09], [-.01, .11, 0], [-.01, .115, .09], [-.07, .14, .22], [-.16, .13, .33]], .0135, silver),
    box(.075, .02, .105, -.045, .148, 0, black).rotateZ(.0), box(.05, .05, .06, -.01, .118, 0, black), ball(.026, -.052, .165, -.145, 0xc99a3c, 1, .75, 1), tube([-.05, .14, -.145], [-.05, .162, -.145], .008, black)];
  for (const s of [-1, 1]) {
    out.push(tube([-.105, .137, s * .262], [-.19, .127, s * .365], .0185, 0x232426), tube([-.092, .138, s * .24], [-.1, .1365, s * .252], .023, black));
    out.push(bend([[-.07, .135, s * .235], [-.03, .125, s * .27], [-.07, .115, s * .33], [-.13, .11, s * .375]], .0055, 0x2c2e30), bend([[-.06, .13, s * .22], [.05, .15, s * .12], [.09, .06, s * .04], [.05, -.1, s * .02]], .0045, 0x111111));
  }
  for (let i = 0; i <= 8; i++) { const z = -.17 + i * .0425; out.push(tube([.1, -.13, z], [.08, .06, z * 1.1], .003, black, .003, 4), tube([.34, -.13, z], [.38, .06, z * 1.1], .003, black, .003, 4), tube([.1, -.13, z], [.34, -.13, z], .003, black, .003, 4)); }
  for (let i = 1; i < 6; i++) for (const s of [-1, 1]) out.push(tube([.1 + i * .04, -.13, s * .17], [.08 + i * .05, .06, s * .187], .003, black, .003, 4));
  for (const y of [-.13, -.04, .06]) { const k = (y + .13) / .19, w = .17 + k * .017, a = .1 - k * .02, b = .34 + k * .04; for (const [p, q] of [[[a, y, -w], [b, y, -w]], [[b, y, -w], [b, y, w]], [[b, y, w], [a, y, w]], [[a, y, w], [a, y, -w]]]) out.push(tube(p, q, y > 0 ? .007 : .004, black, y > 0 ? .007 : .004, 5)); }
  return merge(out);
}
/** Gloved hands on the grips, and the ends of the sleeves. */
export function hands() {
  const glove = 0x2a2523, out = [];
  for (const s of [-1, 1]) {
    out.push(ball(.042, -.16, .148, s * .318, glove, 1.15, .75, 1.15));
    for (let i = 0; i < 4; i++) { const t = i / 3, x = -.118 - t * .055, z = s * (.277 + t * .066); out.push(bend([[x - .02, .162, z + s * .008], [x + .017, .158, z - s * .006], [x + .03, .135, z - s * .012], [x + .014, .112, z - s * .008]], .0125, glove, 8), ball(.0125, x + .014, .112, z - s * .008, glove)); }
    out.push(bend([[-.17, .155, s * .3], [-.15, .15, s * .262], [-.115, .135, s * .243]], .0135, glove, 8), ball(.0135, -.115, .135, s * .243, glove));
    out.push(tube([-.19, .155, s * .33], [-.27, .185, s * .35], .034, glove, .041, 14), tube([-.25, .178, s * .346], [-.62, .33, s * .33], .05, 0x35404a, .066, 16));
  }
  return merge(out);
}
/** An ordinary bicycle without its wheels, its frame white to be tinted; from afar, a few sticks with them. */
export function cycle(far = false) {
  const w = 0xffffff, k = 0x1a1b1d, n = far ? 4 : 10, t = (a, b, r, c = w) => tube(a, b, r, c, r, n), out = [
    t([-.05, .34, 0], [.43, .76, 0], .021), t([-.05, .34, 0], [-.2, .84, 0], .018), t([-.18, .78, 0], [.4, .9, 0], .017), t([.39, .96, 0], [.445, .72, 0], .022), ...[-1, 1].flatMap(s => [t([-.05, .34, s * .02], [-.55, .34, s * .055], .01), t([-.18, .76, s * .015], [-.55, .34, s * .055], .009), t([.445, .72, s * .035], [.58, .34, s * .055], .012)]),
    t([-.2, .84, 0], [-.245, .99, 0], .013, k), t([.39, .94, 0], [.35, 1.12, 0], .014, k), ...[-1, 1].map(s => t([.35, 1.12, 0], [.3, 1.14, s * .2], .012, k)), ...[-1, 1].map(s => t([.3, 1.14, s * .2], [.25, 1.137, s * .36], .016, k)), ball(.12, -.27, 1.01, 0, k, 1.15, .3, .62, far ? 6 : 12)];
  if (far) for (const x of [.58, -.55]) out.push(tint(new THREE.TorusGeometry(.32, .02, 3, 14).translate(x, .34, 0), k));
  else out.push(tube([-.05, .34, .045], [-.05, .34, .052], .085, 0x3a3c3f, .085, 20), tube([-.55, .34, .045], [-.55, .34, .052], .035, 0x3a3c3f, .035, 12), t([-.05, .425, .048], [-.55, .375, .048], .005, 0x333333), t([-.05, .255, .048], [-.55, .305, .048], .005, 0x333333));
  return merge(out);
}

export function tree(cards, seed) {
  let s = seed; const r = () => (s = (s * 16807) % 2147483647) / 2147483647, p = [], n = [], u = [], c = [], big = cards < 20 ? 1.75 : 1;
  const wood = [tube([0, 0, 0], [.05, 3, .03], .15, 0x4e453c, .09, 6)];
  for (let i = 0; i < (cards < 20 ? 3 : 7); i++) { const a = i * 2.4, k = 1.2 + r() * .9; wood.push(tube([.05, 2.2 + i * .16, .03], [Math.cos(a) * k, 4.4 + r() * 1.6, Math.sin(a) * k], .06, 0x4e453c, .015, 4)); }
  for (let i = 0; i < cards; i++) {
    const a = r() * 6.283, e = Math.asin(r() * 1.7 - .7), d = Math.cbrt(.3 + r() * .7), C = new THREE.Vector3(Math.cos(a) * Math.cos(e) * 2.1 * d, 5 + Math.sin(e) * 2.35 * d, Math.sin(a) * Math.cos(e) * 2.1 * d);
    const o = C.clone().sub(new THREE.Vector3(0, 4.3, 0)).normalize(), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(r() * 3, r() * 6, r() * 3)), w = (.75 + r() * .4) * big, v = .72 + r() * .45, shade = v * (.62 + .38 * (C.y - 2.8) / 4.4);
    const k = [[-w, -w, 0, 0], [w, -w, 1, 0], [w, w, 1, 1], [-w, w, 0, 1]].map(([x, y, U, V]) => ({ P: new THREE.Vector3(x, y, 0).applyQuaternion(q).add(C), U, V }));
    for (const j of [0, 1, 2, 0, 2, 3]) { const { P, U, V } = k[j]; p.push(P.x, P.y, P.z); n.push(o.x, o.y, o.z); u.push(U, V); c.push(shade, shade, shade); }
  }
  const leaves = new THREE.BufferGeometry(); for (const [k, a, z] of [['position', p, 3], ['normal', n, 3], ['uv', u, 2], ['color', c, 3]]) leaves.setAttribute(k, new THREE.Float32BufferAttribute(a, z));
  return { wood: merge(wood), leaves };
}
export function leafPicture() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 150; i++) {
    const a = r() * 6.283, d = Math.sqrt(r()) * 108, l = 150 + r() * 105; g.save(); g.translate(128 + Math.cos(a) * d, 128 + Math.sin(a) * d); g.rotate(r() * 6.283);
    g.fillStyle = `rgb(${l},${l},${l})`; g.beginPath(); g.moveTo(-13, 0); g.quadraticCurveTo(0, -10, 14, 0); g.quadraticCurveTo(0, 10, -13, 0); g.fill(); g.restore();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
