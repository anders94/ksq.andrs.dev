// Street lamps where they really stand (tools/things.py), of the five kinds seen in Kendall's streets, and the light they
// throw: one picture of the whole town from above says how much falls on each spot, and from where. Everything reads it.
import * as THREE from 'three';
import { ball, bend, box, merge, tint, tube } from './shapes.js';
import { along, foot } from './map.js';
import { Near } from './street.js';
import { shared } from './sky.js';

const IRON = 0x24282a, GREY = 0x5d6365, WARM = 0xffe6bd;
const turned = (pts, c, y = 0, x = 0, n = 18) => tint(new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(...p)), n).translate(x, y, 0), c);
// Each: how high the light hangs, how wide it spreads if not by its height, how far out over the road, how strong, how many are drawn, the size of its glare; its iron; its glass.
const KINDS = [
  { h: 8.1, out: 2.45, power: 3.1, most: 420, glare: .75, iron: () => [tube([0, 0, 0], [0, 7.6, 0], .1, GREY, .06, 10), tube([0, 0, 0], [0, .6, 0], .16, GREY, .13, 10), ...arm(7.5)], glass: () => [box(.46, .03, .2, 2.45, 8.12, 0, WARM)] },
  { h: 6.5, out: 1.5, power: 2.7, most: 140, glare: .7, iron: () => [tube([0, 0, 0], [0, 7.1, 0], .085, IRON, .055, 12), turned([[.2, 0], [.2, .12], [.15, .3], [.16, .8], [.1, .95]], IRON), bend([[0, 6.3, 0], [.35, 6.85, 0], [.9, 7.12, 0], [1.5, 7.14, 0]], .03, IRON, 14), tube([0, 7.1, 0], [0, 7.28, 0], .05, IRON, .01, 8),
    turned([[.02, .72], [.07, .7], [.07, .56], [.13, .5], [.15, .3], [.2, .2], [.33, .08], [.34, .03], [.24, .03]], IRON, 6.5, 1.5)], glass: () => [ball(.23, 1.5, 6.52, 0, WARM, 1, .75, 1)] },
  { h: 4, wide: 6.5, out: 0, power: 2.3, most: 40, glare: .8, iron: () => [tube([0, 0, 0], [0, 3.45, 0], .075, IRON, .055, 12), turned([[.22, 0], [.22, .15], [.16, .35], [.14, .8], [.09, .95]], IRON), turned([[.055, 0], [.11, .05], [.06, .12], [.12, .2], [.15, .28]], IRON, 3.4), tube([0, 4.32, 0], [0, 4.5, 0], .03, IRON, .005, 8)],
    glass: () => [turned([[.13, 0], [.2, .14], [.235, .3], [.2, .45], [.12, .55], [.1, .62], [.02, .68]], WARM, 3.68)] },
  { h: 4.2, wide: 6.8, out: 0, power: 2.4, most: 80, glare: .7, iron: () => [tube([0, 0, 0], [0, 3.9, 0], .065, IRON, .055, 12), tube([0, 3.86, 0], [0, 4, 0], .12, IRON, .12, 12), ...[-.17, .17].map(z => tube([0, 3.9, z], [0, 4.42, z], .018, IRON, .018, 6)), box(.05, .04, .36, 0, 3.92, 0, IRON), turned([[.02, .06], [.5, .02], [.52, 0]], 0xb9bab4, 4.44, 0, 28)],
    glass: () => [tube([0, 4, 0], [0, 4.14, 0], .1, WARM, .12, 12), turned([[.52, 0], [.3, .01], [.02, .02]], 0x8d8672, 4.42, 0, 28)] },
  { h: 3.6, wide: 4.6, out: 0, power: 1.7, most: 260, glare: .6, iron: () => [tube([0, 0, 0], [0, 3.3, 0], .065, IRON, .065, 12), tube([0, 3.72, 0], [0, 3.86, 0], .125, IRON, .11, 14)], glass: () => [tube([0, 3.3, 0], [0, 3.72, 0], .1, WARM, .1, 14)] },
  { h: 8.1, out: 2.45, power: 3.1, most: 60, glare: .75, iron: () => arm(7), glass: () => [box(.46, .03, .2, 2.45, 8.12, 0, WARM)] }, // on a utility pole
];
function arm(y) { return [bend([[0, y, 0], [.5, y + .45, 0], [1.3, 8.16, 0], [2.2, 8.2, 0]], .032, GREY, 12), box(.66, .08, .26, 2.42, 8.18, 0, GREY)]; }

/** Every lamp: the real ones, and where none was seen for a while along a street, one by rule. */
export function lampList(things, map, taken) {
  const all = (things?.all('lamp') ?? []).map(([x, z, dir, kind, on]) => ({ x, z, dir, kind: on ? 5 : kind, r: on ? .01 : .13, y: map.level(x, z) })), near = new Map(), key = (x, z) => `${Math.floor(x / 25)},${Math.floor(z / 25)}`;
  const put = l => { const k = key(l.x, l.z); near.has(k) ? near.get(k).push(l) : near.set(k, [l]); }, real = [...all]; all.forEach(put);
  const lit = (x, z, y) => { for (let i = -25; i < 26; i += 25) for (let j = -25; j < 26; j += 25) for (const l of near.get(key(x + i, z + j)) ?? []) if (Math.abs(l.y - y) < 2 && Math.hypot(l.x - x, l.z - z) < (l.made ? 13 : 24)) return true; return false; };
  for (const e of map.edges) for (let s = 14, k = 0; s < e.len - 8; s += 27, k++) {
    const p = along(e, s), side = k % 2 ? 1 : -1, off = (side > 0 ? e.R : e.L) + .55, x = p.x - Math.sin(p.dir) * off * side, z = p.z + Math.cos(p.dir) * off * side;
    if (!map.inside(x, z) || taken(x, z) || map.paved(x, z, e.up) || map.walls.near(x, z, .6).some(w => { const [X, Z] = foot(w, x, z); return Math.hypot(X - x, Z - z) < .6; })) continue;
    const y = map.level(x, z, e.up); if (lit(x, z, y)) continue; let kind = 0, d = 90; for (const l of real) { const q = Math.hypot(l.x - x, l.z - z); if (q < d && l.kind < 4) { d = q; kind = l.kind; } }
    const l = { x, z, y, dir: p.dir - side * Math.PI / 2, kind, r: .13, made: true }; all.push(l); put(l);
  }
  return all;
}

export function lampMeshes(list, plain, glow) {
  const halo = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uNight: shared.uNight },
    vertexShader: 'varying vec2 p; varying float fade; void main(){ p = uv * 2. - 1.; vec4 at = modelViewMatrix * instanceMatrix * vec4(position, 1.); float d = length(at.xyz); fade = exp(-d * .004); at.xyz -= at.xyz / d * .35; at.xy += p * normal.x * (1. + d * .006); gl_Position = projectionMatrix * at; }',
    fragmentShader: 'varying vec2 p; varying float fade; uniform float uNight; void main(){ float d = length(p), k = max(0., 1. - d); if (uNight < .1) discard; gl_FragColor = vec4(vec3(1., .82, .56) * (k * k * k * .5 + pow(k, 14.) * .8) * fade * uNight, 1.); }' });
  return KINDS.map((K, i) => {
    const g = new THREE.PlaneGeometry(1, 1), at = g.attributes.position, n = g.attributes.normal; for (let j = 0; j < 4; j++) { at.setXYZ(j, K.out, K.h, 0); n.setXYZ(j, K.glare, 0, 0); }
    return new Near(list.filter(l => l.kind === i), i > 1 && i < 5 ? 220 : 300, K.most, [[merge(K.iron()), plain, 1], [merge(K.glass()), glow], [g, halo]]);
  });
}

// ---------------------------------------------------------------- the light
const F = 1.6, FAR = 25, RAYS = 96, FULL = 8; export const light = { FAR, uFirst: { value: null }, uSecond: { value: null }, uCast: { value: null }, uCastAt: { value: new THREE.Vector4() }, uLamps: { value: null }, uLampBox: { value: new THREE.Vector4() }, uNight: shared.uNight };
/** Also notes, for each spot, the two lamps that light it most: how far off to each side, how high they hang, and their share.
    Red: how much light falls on level ground. Green and blue: the side it comes from. Alpha: how high the ground under the lamp is. */
export function lampLight(list, map) {
  const [x0, z0, x1, z1] = map.box, w = Math.ceil((x1 - x0) / F), h = Math.ceil((z1 - z0) / F), sum = new Float32Array(w * h), sx = new Float32Array(w * h), sz = new Float32Array(w * h), base = new Float32Array(w * h), free = new Float32Array(RAYS + 1), best = [0, 1].map(() => ({ e: new Float32Array(w * h), to: new Uint8Array(w * h * 4) }));
  for (const l of list) {
    const K = KINDS[l.kind], X = l.x + Math.cos(l.dir) * K.out, Z = l.z + Math.sin(l.dir) * K.out, walls = map.walls.near(X, Z, FAR).filter(s => s.y0 < l.y + 2 && s.y1 > l.y + 3);
    for (let i = 0; i < RAYS; i++) { // how far it shines each way before a wall
      const a = i / RAYS * 2 * Math.PI, ux = Math.cos(a), uz = Math.sin(a); let d = 99;
      for (const s of walls) { const ex = s.bx - s.ax, ez = s.bz - s.az, k = ux * ez - uz * ex; if (Math.abs(k) < 1e-6) continue; const qx = s.ax - X, qz = s.az - Z, t = (qx * ez - qz * ex) / k, u = (qx * uz - qz * ux) / k; if (t > .3 && t < d && u >= 0 && u <= 1) d = t; }
      free[i] = d;
    }
    free[RAYS] = free[0]; const i0 = Math.max(0, Math.floor((X - FAR - x0) / F)), i1 = Math.min(w - 1, Math.ceil((X + FAR - x0) / F)), j0 = Math.max(0, Math.floor((Z - FAR - z0) / F)), j1 = Math.min(h - 1, Math.ceil((Z + FAR - z0) / F));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = X - (x0 + (i + .5) * F), dz = Z - (z0 + (j + .5) * F), d = Math.hypot(dx, dz); if (d >= FAR) continue; const k = 1 - (d / FAR) ** 2, bare = K.power * (1 + (d / (K.wide ?? K.h)) ** 2) ** -1.45 * k * k; if (bare < .002) continue;
      const q = (Math.atan2(-dz, -dx) / (2 * Math.PI) + 1) % 1 * RAYS, r = Math.floor(q), open = free[r] + (free[r + 1] - free[r]) * (q - r), past = Math.max(0, Math.min(1, (d - open - .8) / 1.4));
      const e = bare * (1 - past); if (e < .002) continue; const o = j * w + i;
      if (sum[o] && Math.abs(base[o] - l.y) > 2.5) { if (e < sum[o]) continue; sum[o] = sx[o] = sz[o] = best[0].e[o] = best[1].e[o] = 0; }
      if (!sum[o]) base[o] = l.y; sum[o] += e; const lean = e * Math.min(2, d / (K.h * .6)) / (d || 1); sx[o] += dx * lean; sz[o] += dz * lean;
      const [A, B] = best, first = e > A.e[o]; if (first) { B.e[o] = A.e[o]; for (let c = 0; c < 3; c++) B.to[o * 4 + c] = A.to[o * 4 + c]; } const to = first ? A : e > B.e[o] ? B : null;
      if (to) { to.e[o] = e; to.to[o * 4] = Math.round(128 + dx / FAR * 127); to.to[o * 4 + 1] = Math.round(128 + dz / FAR * 127); to.to[o * 4 + 2] = Math.round((l.y + K.h + 8) / 32 * 255); }
    }
  }
  const out = new Uint8Array(w * h * 4); for (let o = 0; o < sum.length; o++) { const s = sum[o] || 1; out[o * 4] = Math.min(255, Math.sqrt(sum[o] / (1 + sum[o] * .07) / FULL) * 255); out[o * 4 + 1] = 127.5 + sx[o] / s * 63.7; out[o * 4 + 2] = 127.5 + sz[o] / s * 63.7; out[o * 4 + 3] = Math.max(0, Math.min(255, (base[o] + 8) / 24 * 255)); }
  best.forEach(({ e, to }, k) => { for (let o = 0; o < sum.length; o++) to[o * 4 + 3] = sum[o] ? e[o] / sum[o] * 255 : 0; const t = new THREE.DataTexture(to, w, h); t.needsUpdate = true; light[k ? 'uSecond' : 'uFirst'].value = t; });
  const t = new THREE.DataTexture(out, w, h); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; light.uLamps.value = t; light.uLampBox.value.set(x0, z0, 1 / (w * F), 1 / (h * F));
}

/** Lets the lamps shine on everything in the scene that takes light. */
export function lit(scene) {
  const done = new Set();
  scene.traverse(o => { for (const m of [o.material ?? []].flat()) if (m.isMeshStandardMaterial && !done.has(m)) { done.add(m); shine(m); } });
}
function shine(m) {
  const old = m.onBeforeCompile, key = m.customProgramCacheKey(); m.customProgramCacheKey = () => `${key}|lamps`;
  m.onBeforeCompile = (s, r) => {
    old.call(m, s, r); s.uniforms.uLamps = light.uLamps; s.uniforms.uLampBox = light.uLampBox; s.uniforms.uNight = light.uNight; s.uniforms.uCast = light.uCast; s.uniforms.uCastAt = light.uCastAt;
    const own = /uniform[^;]*\buNight\b/.test(s.fragmentShader) ? '' : 'uniform float uNight;';
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${own} uniform sampler2D uLamps, uCast; uniform vec4 uLampBox, uCastAt;`).replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      if (uNight > .1) {
        vec3 lampAt = cameraPosition - vViewPosition * mat3(viewMatrix), lampN = normal * mat3(viewMatrix); vec4 lamp = texture2D(uLamps, (lampAt.xz + lampN.xz * .9 - uLampBox.xy) * uLampBox.zw);
        float over = lampAt.y - (lamp.a * 24. - 8.); vec2 from = (lamp.gb - .5) * 4.; float shone = 1.;
        if (uCastAt.w > .5 && lampN.y > .6 && over < .6) { vec2 c = (lampAt.xz - uCastAt.xy) / uCastAt.z, k = textureLod(uCast, c * .5 + .5, 1.3).rg; shone -= min(.92, k.r + k.g) * (1. - smoothstep(.82, .98, max(abs(c.x), abs(c.y)))); }
        reflectedLight.directDiffuse += material.diffuseContribution * RECIPROCAL_PI * vec3(1., .81, .56) * shone * lamp.r * lamp.r * ${FULL}. * uNight * (max(lampN.y, 0.) * .9 + max(0., dot(lampN.xz, from)) * .8 + .12) * (1. - smoothstep(4., 10., over)) * smoothstep(-1.6, -.6, over);
      }`);
  };
}
