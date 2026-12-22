// Cars: a smooth shell drawn over a side view, with windows, seams and lamps painted on by the shader. They face +x.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { box, merge, tint } from './shapes.js';
import { shared } from './sky.js';

export const PAINTS = [0xd9dadb, 0x9b9fa3, 0x1b1d20, 0x3b3f44, 0x1d3050, 0x6b1a1c, 0xc8c4ba, 0x2a3d34, 0x74808c, 0xf0f0ee, 0x23272c, 0x8c2a22];
// top and belt: height along the car. glass: windscreen top and foot, back window top and foot, side windows' ends. wheel: front, back, radius.
export const KINDS = [
  { w: .91, top: [[-2.32, .97], [-1.95, 1.05], [-1.72, 1.09], [-.98, 1.39], [-.4, 1.455], [.12, 1.42], [.98, .985], [1.9, .86], [2.18, .76], [2.3, .67]], belt: [[-2.32, .9], [-1.7, .97], [1, .9], [1.9, .8], [2.3, .62]], glass: [.16, .95, -1.0, -1.68, -1.42, .8], doors: [.92, -.12, -1.02], wheel: [1.42, -1.38, .335], lamp: [.665, .8] },
  { w: .94, top: [[-2.28, 1.0], [-2.2, 1.12], [-1.88, 1.55], [-1.3, 1.655], [-.3, 1.68], [.22, 1.63], [1.02, 1.12], [1.95, .99], [2.18, .88], [2.27, .76]], belt: [[-2.28, .95], [-1.9, 1.05], [1.05, 1.02], [1.95, .92], [2.27, .7]], glass: [.27, 1.0, -1.9, -2.17, -1.8, .86], doors: [.95, -.08, -1.0], wheel: [1.4, -1.36, .365], lamp: [.79, .95] },
  { w: .89, top: [[-2.02, .93], [-1.95, 1.05], [-1.5, 1.38], [-.6, 1.5], [.2, 1.445], [1.12, .975], [1.8, .86], [2.0, .74], [2.08, .66]], belt: [[-2.02, .88], [-1.6, .97], [1.1, .89], [1.8, .79], [2.08, .6]], glass: [.27, 1.08, -1.5, -1.91, -1.42, .92], doors: [.98, -.06, -.98], wheel: [1.3, -1.28, .325], lamp: [.66, .82] },
  { w: 1, top: [[-2.65, 2.05], [-2.52, 2.12], [.7, 2.14], [1.0, 2.06], [1.72, 1.24], [2.4, 1.07], [2.55, .93], [2.62, .8]], belt: [[-2.65, 1.12], [1.7, 1.12], [2.4, 1], [2.62, .74]], glass: [1.04, 1.69, 9, 9, .42, 1.5], doors: [1.5, .32, -.95], wheel: [1.72, -1.5, .36], lamp: [.84, .95] }];
const line = (pts, x) => { if (x <= pts[0][0]) return pts[0][1]; for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const [a, b] = pts[i - 1], [c, d] = pts[i]; return b + (d - b) * (x - a) / (c - a); } return pts.at(-1)[1]; };
const soft = (pts, x, r = .09) => { let s = 0; for (let i = -3; i <= 3; i++) s += line(pts, x + i / 3 * r); return s / 7; };

const tag = (g, s) => { g = g.index ? g.toNonIndexed() : g; const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a[i * 3] = s; for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); g.setAttribute('sec', new THREE.BufferAttribute(a, 3)); return g; };
/** `sec`: where on the shell (0 sill, 1 belt, 2 edge of the roof, 3 middle; below 0 not on it), and the heights of roof and belt here. */
export function shell(kind, fine) {
  const K = KINDS[kind], x0 = K.top[0][0], x1 = K.top.at(-1)[0], N = fine ? 46 : 17, low = fine ? 7 : 3, up = fine ? 4 : 2, over = fine ? 4 : 2, rows = [], van = kind === 3;
  for (let i = 0; i <= N; i++) {
    const t = i / N, k = .5 - .5 * Math.cos(Math.PI * t), x = x0 + (x1 - x0) * (t * .6 + k * .4), end = Math.min(x - x0, x1 - x), B = soft(K.belt, x), H = Math.max(B + .025, soft(K.top, x)), front = x > 0;
    const R = front ? .75 : van ? .16 : .4, q = Math.max(0, 1 - end / R), W = K.w * (1 - (front ? .24 : van ? .06 : .16) * q ** 2.4), sill = .24 + .1 * q ** 2, row = [], cabin = Math.min(1, (H - B) / .35);
    const lean = y => (front ? -1 : 1) * q ** 2 * (.05 * Math.max(0, .5 - y) / .2 + (van ? .02 : .1) * Math.max(0, y - .62) / .3);
    for (let j = 0; j <= low; j++) { const v = j / low, y = sill + (B - sill) * v; row.push([x + lean(y), y, W * (.925 + .075 * Math.sin(Math.PI * Math.min(1, v * .86 + .06)) ** .8 - .012 * v), v]); }
    const zb = row.at(-1)[2], ze = W * (van ? .87 : .9 - .15 * cabin), top = H - .012 - .05 * cabin;
    for (let j = 1; j <= up; j++) { const v = j / up; row.push([x + lean(B), B + (top - B) * v, zb + (ze - zb) * (v * .75 + v * v * .25) - .012 * Math.sin(Math.PI * Math.min(1, v * 4)), 1 + v]); }
    for (let j = 1; j <= over; j++) { const v = j / over; row.push([x + lean(B), top + (H - top + .02) * (1 - (1 - v) ** 2.2), ze * (1 - v), 2 + v]); }
    rows.push({ row, H, B });
  }
  const P = [], S = [], I = [], m = rows[0].row.length, full = m * 2 - 1;
  for (const { row, H, B } of rows) for (let j = 0; j < full; j++) { const r = row[j < m ? j : full - 1 - j]; P.push(r[0], r[1], j < m ? r[2] : -r[2]); S.push(r[3], H, B); }
  for (let i = 0; i < N; i++) for (let j = 0; j < full - 1; j++) { const a = i * full + j, b = a + full; I.push(a, b, b + 1, a, b + 1, a + 1); }
  const across = fine ? 8 : 3; // the ends, closed from side to side
  for (const [e, dir] of [[0, -1], [N, 1]]) {
    const { row, H, B } = rows[e], at = []; row.forEach((r, j) => { const l = [e * full + j]; if (j < m - 1) { for (let k = 1; k < across; k++) { const u = 1 - 2 * k / across; P.push(r[0] + dir * .055 * (1 - u * u), r[1], r[2] * u); S.push(r[3], H, B); l.push(P.length / 3 - 1); } l.push(e * full + full - 1 - j); } else for (let k = 1; k <= across; k++) l.push(l[0]); at.push(l); });
    for (let j = 0; j < m - 1; j++) for (let k = 0; k < across; k++) { const [a, b, c, d] = [at[j][k], at[j][k + 1], at[j + 1][k + 1], at[j + 1][k]]; dir > 0 ? I.push(a, b, c, a, c, d) : I.push(a, c, b, a, d, c); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('sec', new THREE.Float32BufferAttribute(S, 3)); g.setIndex(I); g.computeVertexNormals();
  const L = x1 - x0, parts = [g.toNonIndexed(), tag(new THREE.BoxGeometry(L - .5, .5, K.w * 1.3).translate((x0 + x1) / 2, .47, 0), -3)];
  for (const s of [-1, 1]) if (fine) { const y = line(K.belt, K.glass[5]) + .1, x = K.glass[5] - .02; parts.push(tag(new THREE.SphereGeometry(.1, 10, 7).scale(.62, van ? 1.3 : .72, 1.05).translate(x, y, s * (K.w + .1)), -1), tag(new THREE.BoxGeometry(.06, .03, .16).translate(x, y - .06, s * (K.w - .02)), -2)); }
  if (!fine) for (const x of K.wheel.slice(0, 2)) for (const s of [-1, 1]) parts.push(tag(new THREE.CylinderGeometry(K.wheel[2], K.wheel[2], .2, 12).rotateX(Math.PI / 2).translate(x, K.wheel[2], s * (K.w - .13)), -2), tag(new THREE.CylinderGeometry(K.wheel[2] * .66, K.wheel[2] * .66, .21, 10).rotateX(Math.PI / 2).translate(x, K.wheel[2], s * (K.w - .13)), -4));
  if (kind === 1 && fine) for (const s of [-1, 1]) parts.push(tag(new THREE.BoxGeometry(1.7, .03, .035).translate(-.8, 1.645, s * .66), -2));
  return mergeGeometries(parts);
}
/** One wheel about its axle, its face towards +z; radius 1, to be scaled. */
export function rim() {
  const tyre = new THREE.LatheGeometry([[.7, -.3], [.93, -.3], [1, -.22], [1, .22], [.93, .3], [.7, .3]].map(p => new THREE.Vector2(...p)), 22).rotateX(Math.PI / 2), out = [tint(tyre, 0x141516)], face = tint(new THREE.CircleGeometry(.72, 16).translate(0, 0, .06), 0x0d0e0f), alloy = 0xa9adb1;
  out.push(face, tint(new THREE.TorusGeometry(.67, .035, 4, 22).translate(0, 0, .25), alloy), tint(new THREE.CylinderGeometry(.13, .15, .1, 12).rotateX(Math.PI / 2).translate(0, 0, .22), alloy));
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) out.push(tint(new THREE.BoxGeometry(.58, .075, .07).translate(.38, 0, .21).rotateZ(s * .11).rotateZ(i * Math.PI * .4), alloy));
  return merge(out.map(g => { if (g.attributes.uv) g.deleteAttribute('uv'); return g; }));
}
/** Four of them in place, for a car that stands still. */
export function wheels(kind) { const [f, b, r] = KINDS[kind].wheel, z = KINDS[kind].w - .13, w = rim(); return merge([f, b].flatMap(x => [1, -1].map(s => { const g = w.clone().scale(r, r, r * .36 / .33); if (s < 0) g.rotateY(Math.PI); return g.rotateZ(x * 3).translate(x, r, s * z); }))); }

export function carPaint(kind, moving) {
  const K = KINDS[kind], v = (...a) => ({ value: a.length === 2 ? new THREE.Vector2(...a) : a.length === 3 ? new THREE.Vector3(...a) : new THREE.Vector4(...a) }), m = new THREE.MeshPhysicalMaterial({ roughness: .38, metalness: .25, clearcoat: 1, clearcoatRoughness: .05 });
  const own = { uGlass: v(...K.glass.slice(0, 4)), uSide: v(...K.glass.slice(4)), uDoors: v(...K.doors), uWheel: v(...K.wheel), uLamp: v(...K.lamp), uEnds: v(K.top[0][0], K.top.at(-1)[0]), uVan: { value: kind === 3 ? 1 : 0 }, uNight: shared.uNight };
  m.customProgramCacheKey = () => 'car' + moving;
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, own);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec3 sec; varying vec3 vS, vO, vNo; ${moving ? 'attribute float brake; varying float vBrake;' : ''}`).replace('#include <begin_vertex>', `#include <begin_vertex>\nvS = sec; vO = position; vNo = normal; ${moving ? 'vBrake = brake;' : ''}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vS, vO, vNo; ${moving ? 'varying float vBrake;' : ''} uniform vec4 uGlass; uniform vec2 uSide, uLamp, uEnds; uniform vec3 uDoors, uWheel; uniform float uVan, uNight;
      float inside(float d) { return clamp(.5 - d / max(fwidth(d), 1e-4), 0., 1.); }
      float seam(float d) { float w = max(fwidth(d), 1e-4); return (1. - smoothstep(.0035, .0035 + w * 1.2, abs(d))) * min(1., .012 / w); }
      float slab(vec2 p, vec2 h, float r) { vec2 q = abs(p) - h + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      float shine = 1., rough = .38, metal = .25; vec3 lamp = vec3(0.);
      { float s = vS.x, H = vS.y, B = vS.z, az = abs(vO.z); vec3 o = vO, c = diffuseColor.rgb; float ax = min(length(o.xy - vec2(uWheel.x, uWheel.z)), length(o.xy - vec2(uWheel.y, uWheel.z)));
        if (s > -.5) {
          if (ax < uWheel.z + .055 && az > .45) discard;
          float nose = uEnds.y - o.x, tail = o.x - uEnds.x, blackish = 0., glass = 0.;
          // Windows
          float side = max(max(B + .03 - o.y, o.y - H + .085), max(uSide.x + (o.y - B) * .42 * (1. - uVan) - o.x, o.x - uSide.y + (o.y - B) * .3)); side = s > .98 && s < 2.02 ? side : 1.;
          float e = (s - 2.) * .68, t1 = max(max(o.x - uGlass.y, uGlass.x - o.x), .055 - e), t2 = max(max(uGlass.w - o.x, o.x - uGlass.z), .075 - e), pane = min(side, s > 2. ? min(t1, t2) : 1.);
          if (uVan > .5 && tail < .12) pane = min(pane, slab(vec2(az - .42, o.y - 1.5), vec2(.3, .22), .06));
          blackish = inside(pane - .016); glass = inside(pane); if (s < 2.) glass *= 1. - inside(abs(o.x - uDoors.y) - .035) * (1. - uVan);
          // Doors, bonnet, boot
          float under = step(s, 1.02) * smoothstep(uWheel.z - .02, uWheel.z, o.y) * step(.09, ax - uWheel.z), lines = under * max(max(seam(o.x - uDoors.x + (B - o.y) * .1), seam(o.x - uDoors.y)), seam(o.x - uDoors.z - max(0., o.y - .62) * -.35)) + under * .7 * seam(o.y - uWheel.z) * step(uDoors.z, o.x) * step(o.x, uDoors.x);
          lines = max(lines, step(1.5, s) * step(H - B, .12) * max(seam(az - .66), step(az, .66) * max(seam(nose - .2), seam(tail - .06))) * step(uGlass.y - .02, max(o.x, uGlass.w - o.x + uGlass.y)));
          if (uVan > .5) lines = max(lines, step(tail, .12) * seam(o.z)); c *= 1. - .8 * min(1., lines);
          vec2 h = vec2(min(abs(o.x - uDoors.y - .17), abs(o.x - uDoors.z - .2)), o.y - B + .1); float grip = inside(slab(h, vec2(.085, .013), .012)) * step(s, 1.) * step(uWheel.y, o.x); c = mix(c, c * .55 + .08, grip);
          c *= mix(.62, 1., smoothstep(.22, .7, o.y)) * (1. - .16 * step(s, 1.) * smoothstep(.035, 0., abs(o.y - B + .2)) * (1. - smoothstep(.0, .03, o.y - B + .2)));
          // Plastic along the bottom, grille, plates
          float trim = max(inside(o.y - .3), inside(ax - uWheel.z - .055 - (uLamp.x > .75 ? .05 : .012)) * step(.45, az));
          float fore = step(nose, .3) * step(.35, vNo.x), aft = step(tail, .3) * step(.35, -vNo.x), gy = uLamp.x - .13;
          float grille = fore * inside(slab(vec2(az, o.y - gy + az * az * .06), vec2(.46, .075), .04)); trim = max(trim, fore * inside(slab(vec2(az, o.y - .36), vec2(.62, .035), .03)));
          c = mix(c, vec3(.018), max(max(trim, blackish), grille)); c += grille * .1 * step(.5, fract(o.y * 38.)); rough = mix(rough, .75, trim); shine = 1. - trim;
          float plate = max(aft * inside(slab(vec2(az, o.y - uLamp.y + .13 + uVan * .2), vec2(.155, .076), .012)), fore * inside(slab(vec2(az, o.y - .47), vec2(.155, .076), .012)));
          float ink = step(.32, fract(o.z * 19.)) * step(abs(o.y - (fore > .5 ? .47 : uLamp.y - .13 - uVan * .2)), .03) * step(az, .13); c = mix(c, mix(vec3(.72), vec3(.35, .06, .06), ink), plate); shine *= 1. - plate;
          // Lamps
          float wide = az - .5, head = step(nose, .52) * step(.05, vNo.x) * inside(slab(vec2(az - .72, o.y - uLamp.x - (az - .6) * .12), vec2(.23, .062 - max(0., .7 - az) * .11), .03)), eye = smoothstep(.06, .03, abs(length(vec2(az - .7, (o.y - uLamp.x - .01) * 1.1)) - .0));
          float rear = step(tail, .34) * step(vNo.x, .2) * inside(uVan > .5 ? slab(vec2(az - .93, o.y - 1.02), vec2(.09, .2), .03) : slab(vec2(az - .74, o.y - uLamp.y - (az - .6) * .08), vec2(.27, .06), .03)); rear *= step(s, 2.);
          c = mix(c, mix(vec3(.16, .17, .18), vec3(.85, .88, .9), eye * .8 + .12), head); c = mix(c, vec3(.34, .012, .014), rear); rough = mix(rough, .12, max(head, rear));
          ${moving ? 'lamp = head * (.15 + eye) * vec3(1., .95, .86) * (.35 + uNight * 5.) + rear * vec3(1., .03, .02) * (uNight * .9 + vBrake * (1.1 + uNight));' : ''}
          // Glass, with a hint of seats behind
          float seat = max(smoothstep(.13, .1, abs(o.x + .32)), smoothstep(.13, .1, abs(o.x + 1.12))) * step(o.y, H - .24) * step(s, 2.); c = mix(c, vec3(.022, .027, .031) + vec3(.012) * seat, glass); rough = mix(rough, .03, glass); metal *= 1. - max(max(trim, glass), max(plate, max(head, rear)));
        } else { shine = s > -1.5 ? 1. : 0.; if (s < -1.5) { c = s < -3.5 ? vec3(.3) : s < -2.5 ? vec3(.006) : vec3(.02); rough = s < -3.5 ? .35 : .8; metal = 0.; } }
        diffuseColor.rgb = c; }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = rough;').replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = metal;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= shine;').replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
      { // low down, a car mirrors the street and not the sky
        vec3 r = inverseTransformDirection(reflect(-geometryViewDir, normal), viewMatrix); float sky = mix(.16, 1., smoothstep(.04, .42, r.y + .03 * sin(r.x * 9. + r.z * 7.))); radiance *= sky; clearcoatRadiance *= sky; }`).replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += lamp;');
  };
  return m;
}
/** What the headlamps throw on the road at night. */
export function beam() {
  return [new THREE.PlaneGeometry(15, 7).rotateX(-Math.PI / 2).translate(9.6, .05, 0), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -16, uniforms: { uNight: shared.uNight },
    vertexShader: 'varying vec2 p; void main(){ p = uv; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }',
    fragmentShader: 'varying vec2 p; uniform float uNight; void main(){ float w = .1 + p.x * .38, z = abs(p.y - .5) / w, k = smoothstep(1., .15, z) * smoothstep(0., .12, p.x) * pow(1. - p.x, 1.6); gl_FragColor = vec4(vec3(1., .93, .8) * k * uNight * .4, 1.); }' })];
}
