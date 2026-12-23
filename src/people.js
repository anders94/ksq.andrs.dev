// People: bodies that bend at hip, knee, shoulder and elbow in the shader. They face +x and stand 1.76 m.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const SKIN = 0, HAIR = 1, TOP = 2, LEGS = 3, SHOE = 4, BAG = 5, EYE = 6, SHIRT = 7;
let coarse = false; // while the ones for further off are made
/** A tube through rings [x, y, z, half depth, half width], closed at both ends. limb: 0 body, 1 and 2 legs, 3 and 4 arms. */
function flesh(rings, job, limb = 0, n = 12) {
  if (coarse) n = Math.max(5, Math.round(n * .55));
  const P = [], I = [], add = (x, y, z) => P.push(x, y, z) / 3 - 1, across = Math.abs(rings.at(-1)[1] - rings[0][1]) < Math.abs(rings.at(-1)[0] - rings[0][0]);
  for (const [x, y, z, a, b] of rings) for (let i = 0; i < n; i++) { const t = i / n * Math.PI * 2; across ? add(x, y + Math.cos(t) * a, z + Math.sin(t) * b) : add(x + Math.cos(t) * a, y, z + Math.sin(t) * b); }
  for (let r = 0; r < rings.length - 1; r++) for (let i = 0; i < n; i++) { const a = r * n + i, b = r * n + (i + 1) % n; I.push(a, b, a + n, b, b + n, a + n); }
  const s = add(...rings[0]), e = add(...rings.at(-1)), l = (rings.length - 1) * n; for (let i = 0; i < n; i++) I.push(s, (i + 1) % n, i, e, l + i, l + (i + 1) % n);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals();
  // Whichever way the rings ran, the skin faces outward.
  const p = g.attributes.position, m = g.attributes.normal; let out = 0; for (let r = 0; r < rings.length; r++) for (let i = 0; i < n; i++) { const k = r * n + i, c = rings[r]; out += (p.getX(k) - c[0]) * m.getX(k) + (p.getY(k) - c[1]) * m.getY(k) + (p.getZ(k) - c[2]) * m.getZ(k); }
  if (out < 0) { const x = g.index.array; for (let i = 0; i < x.length; i += 3) [x[i], x[i + 1]] = [x[i + 1], x[i]]; g.computeVertexNormals(); }
  return label(g, job, limb);
}
function label(g, job, limb = 0) { g = g.index ? g.toNonIndexed() : g; const n = g.attributes.position.count, a = new Float32Array(n * 2); for (let i = 0; i < n; i++) { a[i * 2] = job; a[i * 2 + 1] = limb; } g.setAttribute('part', new THREE.BufferAttribute(a, 2)); if (g.attributes.uv) g.deleteAttribute('uv'); return g; }
const orb = (r, x, y, z, sx, sy, sz, job, n = 12, limb = 0) => label(new THREE.SphereGeometry(r, coarse ? 6 : n, coarse ? 4 : Math.ceil(n * .7)).scale(sx, sy, sz).translate(x, y, z), job, limb);

/** A head on its neck, with the look's hair or hat. */
function head(look, out, helmet = false) {
  out.push(flesh([[-.008, 1.44, 0, .05, .052], [.002, 1.58, 0, .046, .05]], SKIN, 0, 10));
  // Head: skull, jaw, nose, ears, eyes
  const skull = new THREE.SphereGeometry(1, coarse ? 9 : 18, coarse ? 7 : 14), p = skull.attributes.position; for (let i = 0; i < p.count; i++) { let x = p.getX(i), y = p.getY(i), z = p.getZ(i); const jaw = Math.max(0, -y); z *= 1 - jaw * .34; if (x > 0) x *= 1 - .08 * Math.abs(z); x += jaw * .1; p.setXYZ(i, .012 + x * .096, 1.655 + y * .118, z * .078); }
  skull.computeVertexNormals(); out.push(label(skull, SKIN), label(new THREE.ConeGeometry(.0135, .042, 7).rotateZ(-.32).translate(.111, 1.648, 0), SKIN));
  for (const s of [-1, 1]) out.push(orb(.02, .0, 1.65, s * .077, .7, 1.25, .45, SKIN, 7), orb(.0085, .098, 1.672, s * .03, .6, .8, 1.25, EYE, 6), label(new THREE.BoxGeometry(.01, .006, .028).rotateY(s * -.25).translate(.1, 1.692, s * .031), HAIR));
  out.push(label(new THREE.BoxGeometry(.006, .005, .034).translate(.1, 1.606, 0), EYE + 2));
  // Hair and hats
  const cap = (d, y, a, b, c, job, x = -.012) => out.push(label(new THREE.SphereGeometry(1, coarse ? 9 : 18, coarse ? 5 : 10, 0, Math.PI * 2, 0, Math.PI * d).rotateZ(.38).scale(a, b, c).translate(x, y, 0), job));
  if (helmet) { cap(.52, 1.69, .132, .112, .1, BAG, -.008); out.push(flesh([[-.004, 1.685, 0, .128, .097], [-.004, 1.705, 0, .131, .1]], BAG, 0, 16)); for (const z of [-.045, 0, .045]) out.push(orb(.05, -.004, 1.783 - Math.abs(z) * .25, z, 1.35, .2, .17, EYE, 8)); for (const s of [-1, 1]) out.push(label(new THREE.BoxGeometry(.012, .13, .006).rotateZ(.25).translate(.03, 1.625, s * .074), EYE)); out.push(orb(.09, -.03, 1.655, 0, .82, .8, .86, HAIR)); }
  else if (look === 2) { out.push(flesh([[0, 1.69, 0, .108, .09], [-.002, 1.72, 0, .11, .092], [-.008, 1.765, 0, .096, .08], [-.012, 1.795, 0, .05, .043]], BAG, 0, 16), flesh([[0, 1.685, 0, .114, .096], [0, 1.722, 0, .115, .097]], BAG, 0, 16), orb(.1, -.03, 1.655, 0, .8, .75, .8, HAIR)); }
  else if (look === 4) out.push(orb(.115, -.055, 1.5, 0, .9, .55, 1.05, TOP), flesh([[-.03, 1.5, 0, .075, .09], [-.05, 1.56, 0, .06, .075]], TOP));
  if (look !== 2 && !helmet) { cap(.52, 1.668, .11, .122, .09, HAIR); out.push(orb(.09, -.035, 1.675, 0, .88, 1.15, .93, HAIR)); }
  if (look === 1) out.push(flesh([[-.055, 1.72, 0, .06, .08], [-.07, 1.6, 0, .055, .09], [-.085, 1.46, 0, .04, .092], [-.1, 1.34, 0, .02, .07]], HAIR)); if (look === 3) out.push(orb(.045, -.105, 1.745, 0, 1, 1, 1, HAIR, 9));
}
export const LOOKS = 5;
/** 0 jacket, 1 long hair and long coat, 2 hat and backpack, 3 shirt and bun, 4 hood and shoulder bag */
export function person(look, far = false) {
  coarse = far;
  const slim = look === 1 || look === 3, sh = slim ? .172 : .195, wide = slim ? .9 : 1, out = [], hem = look === 1 ? .7 : look === 3 ? .86 : .8, puff = look === 2 || look === 4 ? 1.1 : 1;
  out.push(flesh([[-.005, hem, 0, .128 * puff + (look === 1 ? .06 : .012), .172 * wide + (look === 1 ? .04 : .006)], [-.005, .93, 0, .125 * puff + (look === 1 ? .02 : 0), .17 * wide + (look === 1 ? .012 : 0)], [0, 1.08, 0, .108 * puff, .145 * wide * puff], [.008, 1.24, 0, .125 * puff, .168 * wide * puff], [.0, 1.37, 0, .112 * puff, sh - .005], [-.008, 1.435, 0, .085, sh - .05], [-.012, 1.475, 0, .06, .075], [-.008, 1.5, 0, .055, .06]], TOP, 0, 16));
  if (look !== 4) out.push(flesh([[-.012, 1.45, 0, .072, .078], [-.004, 1.515, 0, .066, .068]], look === 0 ? SHIRT : TOP));
  out.push(flesh([[0, .8, 0, .11, .15 * wide], [0, .98, 0, .112, .152 * wide]], LEGS));
  head(look, out);
  for (const s of [-1, 1]) {
    const leg = s < 0 ? 1 : 2, arm = s < 0 ? 3 : 4, z = s * .083 * wide, a = s * (sh + .012), f = puff;
    out.push(flesh([[0, .94, z, .088, .08], [.004, .8, z, .084, .078], [.008, .64, z, .068, .064], [.012, .5, z, .056, .054], [.004, .42, z, .055, .052], [-.008, .3, z, .053, .048], [-.004, .16, z, .044, .042], [-.002, .075, z, .046, .044]], LEGS, leg, 10));
    out.push(flesh([[-.075, .05, z, .035, .032], [-.05, .055, z, .052, .04], [.02, .052, z, .05, .042], [.1, .036, z, .034, .046], [.165, .028, z, .026, .036]], SHOE, leg, 10));
    out.push(flesh([[-.007, 1.462, a - s * .075, .024, .03], [-.006, 1.447, a - s * .042, .046 * f, .046], [-.005, 1.415, a - s * .014, .056 * f, .05 * f], [-.004, 1.37, a, .056 * f, .05 * f], [-.002, 1.27, a + s * .012, .05 * f, .046 * f], [0, 1.13, a + s * .018, .043 * f, .041 * f], [.002, 1.0, a + s * .02, .038 * f, .036 * f], [.004, .885, a + s * .02, .034 * f, .032 * f]], TOP, arm, 10));
    out.push(flesh([[.004, .9, a + s * .02, .024, .02], [.008, .845, a + s * .019, .036, .019], [.014, .79, a + s * .014, .032, .016], [.018, .735, a + s * .008, .018, .012]], SKIN, arm, 8), flesh([[.03, .86, a + s * .006, .012, .012], [.052, .81, a, .01, .01]], SKIN, arm, 6));
  }
  if (look === 2) { out.push(flesh([[-.19, .98, 0, .07, .12], [-.205, 1.06, 0, .092, .142], [-.2, 1.28, 0, .088, .14], [-.18, 1.41, 0, .05, .1]], BAG, 0, 12)); for (const s of [-1, 1]) out.push(flesh([[.12, 1.08, s * .1, .012, .02], [.142, 1.25, s * .1, .012, .02], [.11, 1.41, s * .1, .012, .02], [-.0, 1.465, s * .1, .02, .02], [-.12, 1.4, s * .1, .012, .02]], BAG, 0, 6)); }
  if (look === 4) out.push(flesh([[.0, .76, .215, .15, .045], [.0, .95, .215, .14, .045], [.0, .97, .212, .13, .03]], BAG), flesh([[.0, .95, .2, .016, .012], [.115, 1.2, .1, .014, .014], [.07, 1.44, -.09, .02, .016], [-.05, 1.45, -.1, .02, .016]], BAG, 0, 6));
  return mergeGeometries(out);
}
export const RIDERS = 4;
/** Someone on a bike, about the bike's own middle: 0 plain, 1 long hair, 2 backpack, 3 no helmet. Legs and cranks are placed by the shader. */
export function rider(look, far = false) {
  coarse = far; const out = [], h = [], slim = look === 1, sh = slim ? .175 : .195;
  out.push(flesh([[-.26, .97, 0, .1, .13], [-.255, 1.03, 0, .135, .168], [-.225, 1.13, 0, .125, .155], [-.17, 1.25, 0, .12, .16], [-.1, 1.38, 0, .125, .172], [-.055, 1.46, 0, .11, sh - .005], [-.02, 1.515, 0, .08, sh - .055], [.015, 1.555, 0, .058, .07], [.028, 1.578, 0, .054, .06]], TOP, 0, 16), flesh([[-.25, .95, 0, .11, .13], [-.245, 1.04, 0, .125, .16]], LEGS));
  head(look === 1 ? 1 : look === 3 ? 3 : 0, h, look !== 3); out.push(...h.map(g => g.translate(.045, .085, 0)));
  if (look === 2) out.push(flesh([[-.36, 1.1, 0, .06, .11], [-.365, 1.17, 0, .09, .14], [-.29, 1.36, 0, .09, .14], [-.215, 1.47, 0, .05, .1]], BAG));
  for (const s of [-1, 1]) {
    const k = s < 0 ? 0 : 1; // the thigh hangs from the hip, the shin from the knee, the foot from the ankle, each about its own joint
    out.push(flesh([[-.035, 1.525, s * (sh - .07), .03, .035], [-.02, 1.505, s * (sh - .025), .055, .05], [0, 1.44, s * (sh + .005), .056, .05], [.05, 1.33, s * .23, .047, .045], [.1, 1.25, s * .262, .043, .041], [.165, 1.195, s * .29, .037, .036], [.215, 1.165, s * .305, .031, .031]], TOP, 5, 10), orb(.04, .248, 1.152, s * .312, 1.05, .85, 1.2, look % 2 ? SKIN : SHOE, 9, 5));
    out.push(flesh([[0, .06, s * .09, .075, .07], [0, 0, s * .09, .095, .085], [0, -.2, s * .095, .078, .072], [0, -.4, s * .1, .06, .058], [0, -.48, s * .1, .05, .05]], LEGS, 6 + k, 10), flesh([[0, .05, s * .1, .05, .05], [.004, 0, s * .1, .06, .056], [-.012, -.13, s * .1, .055, .05], [-.004, -.3, s * .1, .042, .04], [0, -.42, s * .1, .043, .042]], LEGS, 8 + k, 10));
    out.push(flesh([[-.075, -.03, s * .1, .035, .032], [-.045, -.028, s * .1, .05, .04], [.02, -.03, s * .1, .048, .042], [.1, -.045, s * .1, .032, .046], [.165, -.053, s * .1, .024, .036]], SHOE, 10 + k, 10));
    const c = -s * .17; out.push(label(new THREE.BoxGeometry(.2, .028, .014).translate(-.05 + c / 2, .34, s * .075), EYE, 12), label(new THREE.BoxGeometry(.085, .02, .09).translate(-.05 + c, .34, s * .115), EYE, 12));
  }
  return mergeGeometries(out);
}
export const BEND = `attribute vec2 part; attribute vec2 gait;
  vec2 rotated(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }
  void walk(inout vec3 p, inout vec3 n) {
    float limb = part.y, k = gait.y;
    if (limb > 4.5) { // on a bike: gait is how far the cranks and the bars are turned
      if (limb < 5.5) { float a = -k * smoothstep(.0, .22, p.x); p.xz = rotated(p.xz - vec2(.42, 0.), a) + vec2(.42, 0.); return; }
      if (limb > 11.5) { p.xy = rotated(p.xy - vec2(-.05, .34), gait.x) + vec2(-.05, .34); n.xy = rotated(n.xy, gait.x); return; }
      float a = gait.x + mod(limb, 2.) * 3.14159; vec2 hip = vec2(-.24, 1.01), ankle = vec2(-.14 + cos(a) * .17, .428 + sin(a) * .17), d = ankle - hip; float l = min(length(d), .895), q = atan(d.y, d.x) + acos(clamp((l * l + .018) / (.92 * l), -1., 1.)); vec2 knee = hip + .46 * vec2(cos(q), sin(q)), e = ankle - knee, at = limb < 7.5 ? hip : limb < 9.5 ? knee : ankle;
      float w = limb < 7.5 ? q + 1.5708 : limb < 9.5 ? atan(e.y, e.x) + 1.5708 : -.1 + .18 * sin(a); p.xy = rotated(p.xy, w) + at; n.xy = rotated(n.xy, w); return;
    }
    if (limb > .5 && limb < 2.5) { // a leg: the knee gives while it swings forward
      float t = gait.x + (limb > 1.5 ? 3.14159 : 0.), hip = (sin(t) * .43 + .05) * k, knee = -(.06 + .95 * pow(max(0., cos(t + .25)), 1.4)) * k, w = 1. - smoothstep(.43, .55, p.y), h = 1. - smoothstep(.84, .96, p.y), foot = (1. - smoothstep(.05, .1, p.y)) * (.28 * max(0., -sin(t)) * k);
      p.xy = rotated(p.xy - vec2(0., .08), -foot) + vec2(0., .08); p.xy = rotated(p.xy - vec2(.01, .49), knee * w) + vec2(.01, .49); p.xy = rotated(p.xy - vec2(0., .91), hip * h) + vec2(0., .91); n.xy = rotated(n.xy, knee * w + hip * h - foot);
    } else if (limb > 2.5) {
      float t = gait.x + (limb > 3.5 ? 0. : 3.14159), sh = sin(t) * .4 * k, el = .16 + (.24 + .2 * sin(t)) * k, w = 1. - smoothstep(1.08, 1.19, p.y), h = 1. - smoothstep(1.36, 1.46, p.y);
      p.xy = rotated(p.xy - vec2(0., 1.13), el * w) + vec2(0., 1.13); p.xy = rotated(p.xy - vec2(0., 1.41), sh * h) + vec2(0., 1.41); n.xy = rotated(n.xy, el * w + sh * h);
    } else { float a = sin(gait.x) * .07 * k * smoothstep(.95, 1.3, p.y) * (1. - smoothstep(1.44, 1.52, p.y)); p.xz = rotated(p.xz, a); n.xz = rotated(n.xz, a); }
  }`;
export function clothes() {
  const m = new THREE.MeshStandardMaterial({ roughness: .85 }), depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${BEND}\nattribute vec3 skin, hair, legs, bag; varying vec3 vTone, vAt; varying float vJob;`)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvec3 stood = position; walk(stood, objectNormal);').replace('#include <begin_vertex>', `vec3 transformed = stood; vAt = position; vJob = part.x;
      #ifdef USE_INSTANCING_COLOR
        vec3 top = instanceColor;
      #else
        vec3 top = vec3(.5);
      #endif
      vTone = vJob < .5 ? skin : vJob < 1.5 ? hair : vJob < 2.5 ? top : vJob < 3.5 ? legs : vJob < 4.5 ? vec3(.035, .032, .03) : vJob < 5.5 ? bag : vJob < 6.5 ? vec3(.02) : vJob < 7.5 ? vec3(.62) : skin * vec3(.62, .4, .38);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTone, vAt; varying float vJob;').replace('#include <color_fragment>', `diffuseColor.rgb = vTone; { vec3 q = vAt;
      if (vJob > 1.5 && vJob < 2.5) { float f = step(0., q.x) * step(abs(q.z), .1) * step(q.y, 1.46); diffuseColor.rgb *= 1. - .5 * f * (1. - smoothstep(.003, .009, abs(q.z))) - .25 * f * step(q.y, 1.02) * (1. - smoothstep(.003, .01, abs(abs(q.z) - .085 - (q.y - .9) * .2))) * step(.86, q.y); diffuseColor.rgb *= .96 + .04 * sin(q.y * 46. + sin(q.z * 23. + q.x * 17.) * 1.6); }
      if (vJob > 2.5 && vJob < 3.5) diffuseColor.rgb *= (.94 + .06 * sin(q.y * 38. + q.x * 30.)) * mix(1., .62, smoothstep(.06, 0., abs(q.z)));
      if (vJob > .5 && vJob < 1.5) diffuseColor.rgb *= .8 + .3 * sin(atan(q.z, q.x + .02) * 46. + q.y * 20.) * .5; if (vJob > 3.5 && vJob < 4.5 && q.y < .022) diffuseColor.rgb = vec3(.5); }`);
  };
  depth.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${BEND}`).replace('#include <begin_vertex>', 'vec3 transformed = position, nn = vec3(0., 1., 0.); walk(transformed, nn);'); };
  return [m, depth];
}
const COATS = [0x23262b, 0x7c2b27, 0x2c4566, 0x55593f, 0xa88150, 0x6f7378, 0xcfc9bb, 0x33443c, 0xb36a28, 0x46324e, 0x1d2a3a, 0x8d9aa3], SKINS = [0xe0b594, 0xc68e6a, 0x8d5a3c, 0x5b3a28, 0xf0c9ab, 0xd6a37e], HAIRS = [0x1c1613, 0x2c1e15, 0x5a3b22, 0x9a7850, 0x777777, 0x6e2f24], TROUSERS = [0x23272e, 0x2f3d56, 0x4c4640, 0x17181c, 0x59616b, 0x7d6f58], BAGS = [0x26292d, 0x6b2f26, 0x3a5064, 0x7a5a38, 0x4d5a44];
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color();
/** The people themselves: called up afresh each frame, in full nearby and simpler further off. */
export class Crowd {
  constructor(scene, count, rand, make = person, looks = LOOKS) {
    this.looks = looks; const [cloth, depth] = clothes(), pick = a => C.set(a[Math.floor(rand() * a.length)]).toArray(), each = Math.ceil(count / looks), sizes = { skin: 3, hair: 3, legs: 3, bag: 3, gait: 2 };
    this.own = Array.from({ length: count }, () => ({ top: pick(COATS), skin: pick(SKINS), hair: pick(HAIRS), legs: pick(TROUSERS), bag: pick(BAGS) }));
    this.meshes = [false, true].map(far => Array.from({ length: looks }, (_, l) => {
      const g = make(l, far), m = new THREE.InstancedMesh(g, cloth, each); m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(each * 3), 3);
      for (const k in sizes) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(each * sizes[k]), sizes[k]).setUsage(THREE.DynamicDrawUsage));
      m.customDepthMaterial = depth; m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.count = 0; scene.add(m); return m;
    }));
  }
  begin() { for (const m of this.meshes.flat()) m.count = 0; }
  put(i, x, y, z, dir, size, step, far) { this.pose(i, M.compose(P.set(x, y, z), Q.setFromAxisAngle(UP, -dir), S.setScalar(size)), step, 1, far); }
  pose(i, at, step, second, far) {
    const m = this.meshes[far ? 1 : 0][i % this.looks], k = m.count++, o = this.own[i], a = m.geometry.attributes; m.setMatrixAt(k, at);
    a.gait.setXY(k, step, second); m.instanceColor.set(o.top, k * 3); for (const c of ['skin', 'hair', 'legs', 'bag']) a[c].set(o[c], k * 3);
  }
  done() { for (const m of this.meshes.flat()) { m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true; for (const k of ['skin', 'hair', 'legs', 'bag', 'gait']) m.geometry.attributes[k].needsUpdate = true; } }
}
/** The player: the legs are always in sight, the rest from behind only. */
export function player() {
  const [cloth, depth] = clothes(), all = rider(0), part = all.attributes.part, keep = [[], []]; for (let i = 0; i < part.count; i += 3) keep[part.getY(i) > 5.5 ? 0 : 1].push(i, i + 1, i + 2);
  const tones = { skin: 0xc68e6a, hair: 0x2c1e15, legs: 0x2b3647, bag: 0xd8dad6 };
  return keep.map(list => {
    const g = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'part']) { const a = all.attributes[k], n = a.itemSize, v = new Float32Array(list.length * n); list.forEach((i, j) => { for (let c = 0; c < n; c++) v[j * n + c] = a.array[i * n + c]; }); g.setAttribute(k, new THREE.BufferAttribute(v, n)); }
    for (const k in tones) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(C.set(tones[k]).toArray()), 3)); g.setAttribute('gait', new THREE.InstancedBufferAttribute(new Float32Array(2), 2).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.InstancedMesh(g, cloth, 1); m.setMatrixAt(0, new THREE.Matrix4()); m.setColorAt(0, C.set(0x35404a)); m.customDepthMaterial = depth; m.castShadow = m.receiveShadow = true; m.frustumCulled = false; return m;
  });
}
