// The Red and Green Lines' cars. They face +x; the shader paints on doors, windows and lamps.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { shared } from './sky.js';

export const LINES = {
  red: { long: 20.4, count: 6, speed: 13, hue: 0xb01f2a, every: 5.1, from: 2.55, west: 'ALEWIFE', east: 'BRAINTREE' },
  green: { long: 22, count: 4, speed: 9, hue: 0x1f7a4a, every: 7, from: 0, west: 'MEDFORD/TUFTS', east: 'HEATH STREET' } };
const HALF = [[.95, 1.28], [1.02, 1.35], [1.4, 1.395], [2, 1.4], [2.6, 1.385], [3.0, 1.34], [3.24, 1.2], [3.42, .95], [3.54, .5], [3.58, 0]]; // height, half width
const mark = (g, k) => { g = g.index ? g.toNonIndexed() : g; for (const n of Object.keys(g.attributes)) if (n !== 'position' && n !== 'normal') g.deleteAttribute(n); g.setAttribute('piece', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(k), 1)); return g; };
const lean = y => .4 * Math.max(0, y - 1.8) / 1.8;

/** One car; `lead` has a driver's cab at its +x end. */
export function carriage(line, lead) {
  const { long } = LINES[line], h = long / 2, xs = [-h, -h + .06, -h * .5, 0, h * .5, ...(lead ? [1.4, 1, .7, .45, .25, .1, 0].map(o => h - o) : [h - .06, h])], m = HALF.length, full = m * 2 - 1, P_ = [], I = [];
  for (const x of xs) for (let j = 0; j < full; j++) { let [y, z] = HALF[j < m ? j : full - 1 - j]; if (j >= m) z = -z; const q = lead ? Math.max(0, (x - h + 1.4) / 1.4) : 0; P_.push(x - lean(y) * q * q, y - (y > 3 ? .16 * q ** 3 : 0), z * (1 - .17 * q ** 2.6)); }
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < full - 1; j++) { const a = i * full + j, b = a + full; I.push(a, b, b + 1, a, b + 1, a + 1); }
  for (const [e, d] of [[0, -1], [xs.length - 1, 1]]) for (let j = 0, last = null; j < m; j++) { // the ends, row by row
    const a = e * full + j, b = e * full + full - 1 - j, row = [a]; if (j < m - 1) for (let k = 1; k < 6; k++) { const u = 1 - k / 3; P_.push(P_[a * 3] + d * (lead && d > 0 ? .13 : 0) * (1 - u * u), P_[a * 3 + 1], P_[a * 3 + 2] * u); row.push(P_.length / 3 - 1); } else for (let k = 1; k < 6; k++) row.push(a); row.push(b);
    if (last) for (let k = 0; k < 6; k++) d > 0 ? I.push(last[k], last[k + 1], row[k + 1], last[k], row[k + 1], row[k]) : I.push(last[k], row[k + 1], last[k + 1], last[k], row[k], row[k + 1]); last = row;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P_, 3)); g.setIndex(I); g.computeVertexNormals(); const out = [mark(g, 0)];
  const block = (w, t, d, x, y, z, k) => out.push(mark(new THREE.BoxGeometry(w, t, d).translate(x, y, z), k));
  for (const s of [-1, 1]) { const x = s * long * .36; block(2.9, .28, 1.9, x, .62, 0, 1); for (const a of [-.95, .95]) { out.push(mark(new THREE.CylinderGeometry(.06, .06, 1.6, 8).rotateX(Math.PI / 2).translate(x + a, .45, 0), 2)); for (const z of [-.74, .74]) out.push(mark(new THREE.CylinderGeometry(.41, .41, .12, 20).rotateX(Math.PI / 2).translate(x + a, .46, z), 2)); } for (const z of [-1, 1]) { block(2.5, .2, .14, x, .5, z, 1); block(.5, .3, .2, x, .62, z, 2); } }
  for (const [x, w] of [[-2.6, 2.2], [.2, 2.4], [2.9, 1.6]]) block(w, .5, 2.2, x, .68, 0, 1);
  for (const s of lead ? [-1] : [-1, 1]) { block(.34, 2.25, 1.7, s * (h + .14), 2.1, 0, 1); block(.4, .2, .3, s * (h + .15), .72, 0, 2); } if (lead) block(.3, .2, .4, h + .05, .75, 0, 2);
  for (const x of [-h * .55, h * .42]) { block(3, .26, 1.7, x, 3.62, 0, 3); block(2.4, .05, 1.3, x, 3.77, 0, 1); }
  if (line === 'green' && lead) { const bar = (a, b) => { const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b), l = p.distanceTo(q); out.push(mark(new THREE.CylinderGeometry(.025, .025, l, 6).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.clone().sub(p).normalize())).translate((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2), 1)); }; for (const z of [-.4, .4]) { bar([-.7, 3.6, z], [.5, 4.2, z * .8]); bar([.5, 4.2, z * .8], [-.3, 4.85, z * .6]); } bar([-.3, 4.88, -.85], [-.3, 4.88, .85]); }
  return mergeGeometries(out);
}
/** lamp: 1 leading, −1 trailing, 0 neither. */
export function trainPaint(line, lamp, lead) {
  const L = LINES[line], m = new THREE.MeshStandardMaterial({ roughness: .4, metalness: .35 }), own = { uHue: { value: new THREE.Color(L.hue) }, uDoor: { value: new THREE.Vector3(L.every, L.from, L.long / 2) }, uLamp: { value: lamp }, uCab: { value: lead ? 1 : 0 }, uGreen: { value: line === 'green' ? 1 : 0 }, uOpen: { value: new THREE.Vector2(1, 0) }, uNight: shared.uNight };
  m.customProgramCacheKey = () => 'train'; m.userData.open = own.uOpen; // which side, and how far its doors are open
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, own);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float piece; varying float vK; varying vec3 vO, vNo;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvK = piece; vO = position; vNo = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying float vK; varying vec3 vO, vNo; uniform vec3 uHue, uDoor; uniform vec2 uOpen; uniform float uLamp, uCab, uGreen, uNight;
      float inside(float d) { return clamp(.5 - d / max(fwidth(d), 1e-4), 0., 1.); }
      float seam(float d) { float w = max(fwidth(d), 1e-4); return (1. - smoothstep(.007, .007 + w * 1.2, abs(d))) * min(1., .02 / w); }
      float slab(vec2 p, vec2 h, float r) { vec2 q = abs(p) - h + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
      float dice(float x) { return fract(sin(x * 91.7) * 4371.3); }`)
    .replace('#include <color_fragment>', `float rough = .4, metal = .35; vec3 lit = vec3(0.);
      { vec3 o = vO, c = mix(vec3(.5, .515, .53), vec3(.74, .76, .74), uGreen);
        if (vK < .5) {
          bool face = abs(vNo.x) > .55; float az = abs(o.z), pane = 0., trim = 0.;
          if (!face && o.y < 3.2) {
            float at = abs(mod(o.x - uDoor.y + uDoor.x * .5, uDoor.x) - uDoor.x * .5), gone = step(uDoor.z - 1.25, o.x * uCab), slid = uOpen.y * .6 * step(0., o.z * uOpen.x), gap = inside(slab(vec2(at, o.y - 2.0), vec2(slid + .001, .97), .001)) * step(.02, slid) * (1. - gone), bay = uDoor.x * .5 - .74, mid = uDoor.x * .5 - at;
            float leaf = inside(slab(vec2(at, o.y - 2.0), vec2(.7, 1.02), .06)) * (1. - gone);
            float end = step(uDoor.z - .5, abs(o.x)); pane = max(inside(slab(vec2(at - .34 - slid, o.y - 2.28), vec2(.23, .48), .08)) * leaf * step(slid, at), inside(slab(vec2(mid, o.y - 2.28), vec2(bay - .3, .44), .1)) * (1. - end) * (1. - step(uDoor.z - 2.4, o.x * uCab)) * (1. - inside(abs(mid) - .035))); pane = max(pane, inside(slab(vec2(o.x - uDoor.z + 1.0, o.y - 2.35), vec2(.26, .38), .08)) * uCab);
            float band = uGreen > .5 ? max(inside(o.y - 1.72), inside(abs(o.y - 3.02) - .08)) : max(inside(abs(o.y - 1.5) - .13), inside(abs(o.y - 2.98) - .1)); c = mix(c, uHue, band * (1. - leaf * (1. - uGreen) * .0));
            if (uGreen > .5) c = mix(c, vec3(.035), inside(abs(o.y - 2.28) - .56) * (1. - leaf)); c = mix(c, c * .86 + .04, leaf);
            float lines = max(leaf * seam(at - slid), max(seam(at - .7) * step(abs(o.y - 2.), 1.02) * (1. - gone), seam(o.y - 1.02))); c *= 1. - .75 * lines; c *= 1. - .1 * (1. - uGreen) * step(o.y, 1.34) * step(.5, fract(o.y * 16.)); trim = inside(o.y - 1.02);
            // Behind the glass: light from the ceiling, seats, and a few people
            float n = floor(o.x * 1.7 + (o.z > 0. ? 40. : 0.)), who = step(.55, dice(n)), px = fract(o.x * 1.7) - .5, tall = 2.28 + .28 * dice(n + 3.); float body = who * max(smoothstep(.02, -.02, slab(vec2(px / 1.7, o.y - tall + .55), vec2(.17, .42), .12)), smoothstep(.02, -.02, length(vec2(px / 1.7, o.y - tall)) - .1));
            vec3 room = mix(vec3(.42, .43, .42), vec3(1., .97, .9), smoothstep(2.35, 2.72, o.y)) * mix(1., .28, step(o.y, 2.02)) * mix(1., .12, body); c = mix(c, vec3(.03) + room * .05, pane); lit += room * pane * (.06 + uNight * .95);
            vec3 hall = mix(vec3(.5, .49, .46), vec3(.78, .76, .7), smoothstep(1.3, 2.9, o.y)); hall = mix(hall, vec3(.13, .14, .15), 1. - smoothstep(1.24, 1.3, o.y)); // floor, and the shut doors across the car
            hall = mix(hall, vec3(.05, .06, .07), inside(slab(vec2(abs(at) - .3, o.y - 2.2), vec2(.17, .4), .06))); hall *= 1. - .8 * inside(abs(at) - .012) * step(1.3, o.y); hall = mix(hall, vec3(.85, .7, .2), inside(abs(at - .42) - .02) * step(1.2, o.y)); c = mix(c, hall * .35, gap); lit += gap * hall * (.12 + uNight * .8); lit += leaf * step(.01, uOpen.y) * step(0., o.z * uOpen.x) * inside(length(vec2(at, o.y - 3.1)) - .05) * vec3(1., .5, .1);
          } else if (face && uCab > .5 && vNo.x > 0.) {
            c = mix(uGreen > .5 ? uHue : c, vec3(.03), inside(slab(vec2(az, o.y - 2.5), vec2(1.12, .78), .22))); c = mix(c, uHue, inside(abs(o.y - 1.5) - .13)); pane = inside(slab(vec2(az, o.y - 2.42), vec2(1.02, .5), .16)); c = mix(c, vec3(.02, .025, .03), pane);
            float eye = inside(length(vec2(az - .88, o.y - 1.5)) - .1), tail = inside(length(vec2(az - .62, o.y - 1.5)) - .07); c = mix(c, vec3(.75), eye); c = mix(c, vec3(.3, .01, .01), tail); lit += eye * step(.5, uLamp) * vec3(1., .96, .88) * (1.2 + uNight * 5.) + tail * step(uLamp, -.5) * vec3(1., .04, .02) * (1. + uNight * 1.6);
          } else if (!face) { c = vec3(.36, .37, .38) * (.9 + .1 * step(.5, fract(o.x * 2.))); rough = .7; } else c = vec3(.12);
          rough = mix(rough, .05, pane); metal *= 1. - pane; c = mix(c, vec3(.03), trim);
        } else { c = vK < 1.5 ? vec3(.028) : vK < 2.5 ? vec3(.17, .16, .15) : vec3(.4, .41, .42); rough = .75; }
        diffuseColor.rgb = c; }`)
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = rough;').replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = metal;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += lit;');
  };
  return m;
}
/** Where it is going, in amber, over the driver's window. */
export function board(line, west) {
  const c = document.createElement('canvas'); c.width = 384; c.height = 64; const g = c.getContext('2d'); g.fillStyle = '#080808'; g.fillRect(0, 0, 384, 64); g.fillStyle = '#ffb02e'; g.font = '700 42px ui-monospace, Menlo, monospace'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(LINES[line][west ? 'west' : 'east'], 192, 34, 366);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; const m = new THREE.Mesh(new THREE.PlaneGeometry(1.32, .22).rotateY(Math.PI / 2).rotateZ(.2), new THREE.MeshBasicMaterial({ map: t })); m.position.set(LINES[line].long / 2 + .17 - lean(3.08), 3.08, 0); return m;
}
