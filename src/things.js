// The small things of a street, where they really are (tools/things.py): manholes, drains, mended asphalt, dirt and leaves
// in the gutter, hydrants, bins, benches, signs, poles and their wires.
import * as THREE from 'three';
import { Heap, NOISE, finer } from './city.js';
import { ball, bend, box, cycle, merge, tint, tube, wheel } from './shapes.js';
import { along, measure, rng, WALK } from './map.js';
import { Near } from './street.js';
import { shared } from './sky.js';

/** The list of things. Without it the streets are as they were: bare. */
export async function loadThings() {
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}data/things.json`); if (!r.ok || !r.headers.get('content-type')?.includes('json')) return null;
    const { osm, mapillary, made } = await r.json(), all = k => [...(osm[k] ?? []), ...(mapillary[k] ?? [])]; return { all, wires: mapillary.wires ?? [], ...made };
  } catch (e) { console.info('no street things:', e.message); return null; }
}

export class Things {
  constructor(data, map, scene, street, touch) {
    this.near = []; if (!data) return; this.map = map; this.group = new THREE.Group(); scene.add(this.group);
    const plain = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55, metalness: .15 }), rand = rng(23), posts = street.posts ?? [];
    const free = (x, z, r) => !posts.some(p => Math.abs(p.x - x) < 2 && Math.hypot(p.x - x, p.z - z) < r + p.r + .15);
    const list = (k, r) => data.all(k).filter(([x, z]) => free(x, z, r)).map(([x, z, dir]) => ({ x, z, dir, r, y: map.level(x, z) }));
    const add = (items, far, most, meshes) => { if (!items.length) return; const n = new Near(items, touch ? far * .7 : far, most, meshes); this.near.push(n); this.group.add(...n.meshes); return n; };

    const split = (items, share) => { const a = [[], []]; for (const i of items) a[rand() < share ? 0 : 1].push(i); return a; };
    const [solar, cans] = split(list('bin', .34), .5), racks = list('rack', .3), poles = data.all('pole').map(([x, z, dir]) => ({ x, z, dir, r: .18, y: map.level(x, z) })), [loaded, bare] = split(poles, .3);
    add(list('hydrant', .2), 110, 60, [[hydrant(), plain, 1]]);
    add(solar, 120, 60, [[solarBin(), plain, 1]]); add(cans, 110, 60, [[can(), plain, 1]]);
    add(list('bench', .5), 110, 140, [[bench(), plain, 1]]);
    add(list('cabinet', .45), 130, 50, [[cabinet(), plain, 1]]); add(list('mailbox', .35), 120, 12, [[mailbox(), plain, 1]]);
    add(list('meter', .1), 90, 60, [[meter(), plain, 1]]); add(list('bollard', .1), 90, 40, [[tube([0, 0, 0], [0, .95, 0], .075, 0x2c3032, .075, 12), plain, 1]]);
    add(racks, 90, 80, [[merge([bend([[0, 0, -.38], [0, .62, -.38], [0, .84, -.2], [0, .84, .2], [0, .62, .38], [0, 0, .38]], .024, 0x33383b, 24)]), plain, 1]]);
    const w = wheel(), PAINT = [0x9b2f2a, 0x2b4a72, 0xc9ccce, 0x23272a, 0x3f6b52, 0xb88a2f];
    add(racks.filter(() => rand() < .4).map(q => ({ ...q, x: q.x + Math.cos(q.dir) * .16, z: q.z + Math.sin(q.dir) * .16, dir: q.dir + Math.PI / 2 + (rand() < .5 ? Math.PI : 0), c: PAINT[Math.floor(rand() * 6)] })), 90, 50, [[merge([cycle(), w.clone().translate(.58, .34, 0), w.clone().translate(-.55, .34, 0)]), plain, 1, 1]]);
    // Blue-light telephones: the lamp burns at night.
    const blue = new THREE.MeshStandardMaterial({ color: 0x2f66d8, emissive: 0x2f6cff, emissiveIntensity: 1, roughness: .3 });
    blue.onBeforeCompile = s => { s.uniforms.uNight = shared.uNight; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= .15 + uNight * 5.;'); };
    add(list('phone', .2), 160, 20, [[merge([tube([0, 0, 0], [0, 2.7, 0], .13, 0x24272a, .13, 14), box(.06, .42, .24, .12, 1.3, 0, 0xc9cccd)]), plain, 1], [tube([0, 2.7, 0], [0, 2.95, 0], .1, 0xffffff, .09, 12), blue]]);
    add(bare, 420, 90, [[pole(false), plain, 1]]); add(loaded, 420, 60, [[pole(true), plain, 1]]);

    this.signs(data, add, plain, free); this.lie(data); this.dirt(rand); if (data.wires.length) this.wires(poles, data.wires, rand);
    street.near.push(...this.near); street.things = this.near;
  }

  /** Signs, on posts of their own or on a signal's. */
  signs(data, add, plain, free) {
    const { map } = this, S = 256, c = document.createElement('canvas'); c.width = S * 5; c.height = S * 4; const g = c.getContext('2d'); SIGNS.forEach(([, , draw], i) => { g.save(); g.translate(i % 5 * S + S / 2, Math.floor(i / 5) * S + S / 2); g.scale(S / 2 * .96, S / 2 * .96); g.textAlign = 'center'; g.textBaseline = 'middle'; draw(g); g.restore(); });
    const list = data.all('sign').filter(([x, z, , on]) => on || free(x, z, .06)), p = [], u = [], n = [], shafts = [];
    const put = (x, z, y, dir, i, off) => {
      const [w, h] = SIGNS[i], C = Math.cos(dir), Z = Math.sin(dir), s = Math.max(w, h) / 2 / .96, u0 = i % 5 / 5, v1 = 1 - Math.floor(i / 5) / 4;
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) { p.push(x + C * off + Z * a * s, y + b * s, z + Z * off - C * a * s); n.push(C, 0, Z); u.push(u0 + (a + 1) / 10, v1 - (1 - b) / 8); }
      return h;
    };
    for (const [x, z, dir, on, ...kinds] of list) {
      const y = map.level(x, z); let top = on ? 3.05 : 2.75; if (!on) shafts.push({ x, z, dir, r: .06, y });
      for (const k of kinds) { const h = SIGNS[k][1]; put(x, z, y + top - h / 2, dir, k, on ? .13 : .045); top -= h + .05; }
    }
    for (const [x, z, dir] of data.all('bus')) { if (!free(x, z, .06)) continue; const y = map.level(x, z); shafts.push({ x, z, dir, r: .06, y }); for (const q of [0, Math.PI]) put(x, z, y + 2.45, dir + Math.PI / 2 + q, 18, .045); }
    add(shafts, 130, 160, [[merge([box(.055, 2.8, .055, 0, 1.4, 0, 0x8f9496)]), plain, 1]]);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; const geo = new THREE.BufferGeometry(); for (const [k, a, d] of [['position', p, 3], ['normal', n, 3], ['uv', u, 2]]) geo.setAttribute(k, new THREE.Float32BufferAttribute(a, d));
    const m = new THREE.MeshStandardMaterial({ map: t, alphaTest: .5, side: THREE.DoubleSide, roughness: .45, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: .06 });
    m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\nif (!gl_FrontFacing) diffuseColor.rgb = vec3(.2, .205, .21);').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif (!gl_FrontFacing) totalEmissiveRadiance *= 0.;'); };
    const o = new THREE.Mesh(geo, m); o.castShadow = o.receiveShadow = true; o.matrixAutoUpdate = false; this.group.add(o);
  }

  /** What lies flat: covers, grates, studded pads, arrows; from one picture. */
  lie(data) {
    const { map } = this, S = 256, c = document.createElement('canvas'); c.width = c.height = S * 4; const g = c.getContext('2d'); LIDS.forEach((draw, i) => { g.save(); g.translate(i % 4 * S + S / 2, Math.floor(i / 4) * S + S / 2); g.scale(S / 2 * .97, S / 2 * .97); draw(g); g.restore(); });
    const p = [], u = [], n = [], put = (x, z, dir, l, w, i) => { // l along dir, w across
      const C = Math.cos(dir), Z = Math.sin(dir), u0 = i % 4 / 4, v1 = 1 - Math.floor(i / 4) / 4, q = [[-1, -1], [-1, 1], [1, 1], [1, -1]].map(([a, b]) => { const X = x + C * a * l / 2 - Z * b * w / 2, Y = z + Z * a * l / 2 + C * b * w / 2; return [X, map.level(x, z) - map.base(x, z) + map.base(X, Y) + (map.paved(x, z) ? 0 : map.dip(x, z) - map.dip(X, Y)) + .014, Y, u0 + (b + 1) / 8, v1 - (1 - a) / 8]; });
      for (const j of [0, 1, 2, 0, 2, 3]) { p.push(...q[j].slice(0, 3)); u.push(q[j][3], q[j][4]); n.push(0, 1, 0); }
    };
    data.all('manhole').forEach(([x, z, dir], i) => put(x, z, dir + i * 1.7, .74, .74, i % 3));
    for (const [x, z, dir] of data.all('drain')) put(x, z, dir, .66, .62, 3);
    for (const [x, z, dir] of data.all('valve')) put(x, z, dir, .22, .22, 4);
    for (const [x, z, dir] of data.pads) put(x, z, dir + Math.PI / 2, 1.5, .72, 5);
    for (const [x, z, dir, i] of data.all('arrow')) put(x, z, dir, 3.1, 1.5, 6 + i);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; const geo = new THREE.BufferGeometry(); for (const [k, a, d] of [['position', p, 3], ['normal', n, 3], ['uv', u, 2]]) geo.setAttribute(k, new THREE.Float32BufferAttribute(a, d));
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: t, transparent: true, depthWrite: false, roughness: .6, metalness: .1, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -10 })); m.receiveShadow = true; m.renderOrder = 1.2; m.matrixAutoUpdate = false; this.group.add(m);

    // Mends and stains only darken or lighten what is under them, so they keep its shadows.
    const q = [], at = [], look = [], idx = [], quad = (x, z, dir, l, w, kind, seed) => {
      if (map.hilly(x, z)) return; const C = Math.cos(dir), Z = Math.sin(dir), k = q.length / 3; for (const [a, b] of [[-1, -1], [-1, 1], [1, 1], [1, -1]]) { q.push(x + C * a * l / 2 - Z * b * w / 2, .006, z + Z * a * l / 2 + C * b * w / 2); at.push(a * l / 2, b * w / 2, l / 2, w / 2); look.push(kind, seed); }
      idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
    };
    const rand = rng(9); for (const [x, z, a, l, w] of data.mends) quad(x, z, a, l, w, 0, rand());
    for (const { kind, line } of map.paint) if (kind === 4) { const l = measure(line); for (let s = 4; s < l.len - 2; s += 5.5 + rand() * 4) { const o = along(l, s), k = .5 + rand() * .9; quad(o.x, o.z, rand() * 6.3, k, k, 1, rand()); } }
    const stain = new THREE.BufferGeometry(); for (const [k, a, d] of [['position', q, 3], ['at', at, 4], ['look', look, 2]]) stain.setAttribute(k, new THREE.Float32BufferAttribute(a, d)); stain.setIndex(idx);
    const s = new THREE.Mesh(stain, tone(`
      float f;
      if (vLook.x < .5) { // a mend: older ones have paled, new ones are black, and tar seals the seam
        vec2 e = vAt.zw - abs(vAt.xy); float d = min(e.x, e.y) + (vn(p * 7.) - .5) * .03, in_ = smoothstep(0., .015 + px, d), old = vLook.y;
        f = mix(.5, mix(.27, .6, old) + (vn(p * 31.) - .5) * .07 * fine + (vn(p * 1.7) - .5) * .06, in_); f *= 1. - .3 * (1. - smoothstep(.02, .035 + px, abs(d - .035))) * (1. - smoothstep(.03, .15, px)) * step(.25, fract(old * 7.));
      } else { float r = length(vAt.xy) / vAt.z + (vn(p * 5. + vLook.y * 40.) - .5) * .7; f = .5 - .2 * (1. - smoothstep(.15, .9, r)) * (.5 + vLook.y * .5); }`)); s.renderOrder = .5; s.matrixAutoUpdate = false; this.group.add(s);
  }

  /** Grit and the last leaves, along every kerb. */
  dirt(rand) {
    const { map } = this, p = [], at = [], look = [], idx = [], W = .62;
    for (const l of map.kerbs) {
      let run = 0; const pts = finer(l, 9);
      for (let i = 1; i < pts.length; i++) {
        const [ax, az] = pts[i - 1], [bx, bz] = pts[i], d = Math.hypot(bx - ax, bz - az); if (d < .05) continue; let nx = (bz - az) / d, nz = -(bx - ax) / d; const mx = (ax + bx) / 2, mz = (az + bz) / 2, a = map.isRoad(mx + nx * 1.2, mz + nz * 1.2), b = map.isRoad(mx - nx * 1.2, mz - nz * 1.2);
        run += d; if (a === b || map.hilly(mx, mz)) continue; if (b) { nx = -nx; nz = -nz; }
        const k = p.length / 3; for (const [x, z, s, o] of [[ax, az, run - d, 0], [bx, bz, run, 0], [bx, bz, run, 1], [ax, az, run - d, 1]]) { p.push(x + nx * o * W, .008, z + nz * o * W); at.push(s, o, 0, 0); look.push(0, 0); }
        const turn = (p[k * 3 + 3] - p[k * 3]) * (p[k * 3 + 8] - p[k * 3 + 2]) - (p[k * 3 + 5] - p[k * 3 + 2]) * (p[k * 3 + 6] - p[k * 3]); turn < 0 ? idx.push(k, k + 1, k + 2, k, k + 2, k + 3) : idx.push(k, k + 2, k + 1, k, k + 3, k + 2);
      }
    }
    const geo = new THREE.BufferGeometry(); for (const [k, a, d] of [['position', p, 3], ['at', at, 4], ['look', look, 2]]) geo.setAttribute(k, new THREE.Float32BufferAttribute(a, d)); geo.setIndex(idx);
    const m = new THREE.Mesh(geo, tone('float f = .5 - .2 * pow(clamp(1. - vAt.y, 0., 1.), 1.6) * (.45 + .8 * vn(p * 2.3)) - .05 * (1. - vAt.y) * fine * (vn(p * 43.) - .5);')); m.renderOrder = .6; m.matrixAutoUpdate = false; this.group.add(m);
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(p.map((_, i) => i % 3 === 1 ? 1 : 0), 3));
    const leaves = new THREE.MeshStandardMaterial({ roughness: .95, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -10 });
    leaves.onBeforeCompile = s => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 at; varying float vOff; varying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOff = at.y; vW = position;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vOff; varying vec3 vW; ${NOISE}`).replace('#include <color_fragment>', `#include <color_fragment>
        float px = length(fwidth(vW.xz)), heap = smoothstep(.45, .8, vn(vW.xz * .16 + 5.)) * (1. - smoothstep(.1, 1., vOff + (vn(vW.xz * 3.) - .5) * .5)), a = 0.; vec3 c = vec3(.2, .1, .035);
        for (int k = 0; k < 2; k++) { vec2 q = vW.xz * (11. + float(k) * 3.7) + float(k) * 7.3, i = floor(q); float r = h21(i), t = h21(i + 71.) * 6.28; vec2 f = fract(q) - .5 - (vec2(h21(i + 13.), h21(i + 37.)) - .5) * .35; f = mat2(cos(t), sin(t), -sin(t), cos(t)) * f;
          float on = step(r, heap * .75 + .012) * (1. - smoothstep(.3, .36 + px * 9., length(f * vec2(1., 1.9)))); c = mix(c, mix(vec3(.2, .085, .03), vec3(.3, .19, .055), h21(i + 5.)) * (.55 + h21(i + 9.) * .6), on); a = max(a, on); }
        float far = smoothstep(.02, .06, px); diffuseColor = vec4(mix(c, vec3(.2, .11, .04), far), mix(a, heap * .4, far) * .95); if (diffuseColor.a < .02) discard;`);
    };
    const o = new THREE.Mesh(geo, leaves); o.receiveShadow = true; o.renderOrder = 1.3; o.matrixAutoUpdate = false; this.group.add(o);
  }

  /** Wires hang between poles as ribbons turned to the eye; far off they stay a pixel wide and fade instead. */
  wires(poles, links, rand) {
    const p = [], d = [], k = [], idx = [], N = 10, arm = Math.PI / 2;
    for (const [a, b] of links) {
      const A = poles[a], B = poles[b], same = Math.cos(A.dir - B.dir) > 0 ? 1 : -1;
      for (const [o, y, r, sag] of [[-.95, 10.12, .009, .35], [.35, 10.12, .009, .4], [.95, 10.12, .009, .38], [.16, 8.5, .014, .55], [.18, 6.75, .028, .5], [.18, 6.4, .036, .65]]) {
        const e = (q, s) => [q.x + Math.cos(q.dir) * o * s, q.y + y, q.z + Math.sin(q.dir) * o * s], P = e(A, 1), Q = e(B, same), h = sag * (.8 + rand() * .5), at = t => [P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t - 4 * h * t * (1 - t), P[2] + (Q[2] - P[2]) * t];
        for (let i = 0; i <= N; i++) { const v = at(i / N), w = at(Math.min(1, i / N + .02)), u = at(Math.max(0, i / N - .02)); for (const s of [-1, 1]) { p.push(...v); d.push(w[0] - u[0], w[1] - u[1], w[2] - u[2]); k.push(s, r); } if (i) { const j = p.length / 3 - 4; idx.push(j, j + 1, j + 2, j + 1, j + 3, j + 2); } }
      }
    }
    const geo = new THREE.BufferGeometry(); for (const [n, a, s] of [['position', p, 3], ['way', d, 3], ['side', k, 2]]) geo.setAttribute(n, new THREE.Float32BufferAttribute(a, s)); geo.setIndex(idx);
    const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { tall: { value: 900 } },
      vertexShader: `attribute vec3 way; attribute vec2 side; uniform float tall; varying float vA; void main(){ vec4 v = modelViewMatrix * vec4(position, 1.); vec3 w = normalize((modelViewMatrix * vec4(way, 0.)).xyz), o = cross(w, normalize(v.xyz)); o /= max(length(o), .05);
        float one = -v.z * 2. / (projectionMatrix[1][1] * tall), r = max(side.y, one * .6); v.xyz += o * side.x * r; vA = side.y / r * (1. - smoothstep(140., 320., -v.z)); gl_Position = projectionMatrix * v; }`,
      fragmentShader: 'varying float vA; void main(){ gl_FragColor = vec4(.012, .012, .014, min(1., vA * 1.5)); }' }));
    const size = new THREE.Vector2(); m.onBeforeRender = r => { m.material.uniforms.tall.value = r.getDrawingBufferSize(size).y; };
    m.frustumCulled = false; m.matrixAutoUpdate = false; m.renderOrder = 2; this.group.add(m); this.lines = m;
  }
}

/** Paint that multiplies what is under it by twice f: at .5 nothing changes. p is the place, px the size of a pixel there. */
function tone(body) {
  return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.DstColorFactor, blendDst: THREE.SrcColorFactor, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, toneMapped: false,
    vertexShader: 'attribute vec4 at; attribute vec2 look; varying vec4 vAt; varying vec2 vLook, vP; varying float vFar; void main(){ vAt = at; vLook = look; vP = position.xz; vec4 v = modelViewMatrix * vec4(position, 1.); vFar = -v.z; gl_Position = projectionMatrix * v; }',
    fragmentShader: `varying vec4 vAt; varying vec2 vLook, vP; varying float vFar; ${NOISE} void main(){ vec2 p = vP; float px = length(fwidth(p)), fine = 1. - smoothstep(.01, .04, px); ${body} gl_FragColor = vec4(vec3(mix(f, .5, smoothstep(90., 260., vFar))), 1.); }` });
}

// ------------------------------------------------------------------ models, all facing +x
const lathe = (pts, c, n = 16) => tint(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), n), c);
function hydrant() { // silver, with the blue cap they have in Cambridge
  const s = 0x868b8e, b = 0x1c5f9c;
  return merge([lathe([[0, 0], [.17, 0], [.17, .05], [.115, .06], [.11, .2], [.105, .5], [.15, .52], [.15, .57], [0, .57]], s), lathe([[.15, .57], [.145, .62], [.12, .7], [.07, .76], [.035, .78], [.035, .84], [0, .84]], b),
    tube([0, .42, -.21], [0, .42, .21], .055, s, .055, 12), ...[-1, 1].map(k => tube([0, .42, k * .19], [0, .42, k * .235], .065, b, .065, 8)), tube([0, .4, 0], [.2, .4, 0], .075, s, .075, 12), tube([.18, .4, 0], [.23, .4, 0], .088, b, .088, 8)]);
}
function solarBin() {
  const k = 0x1d2122; return merge([box(.66, 1.12, .64, 0, .6, 0, k), box(.7, .05, .68, 0, .05, 0, 0x2d3233), box(.64, .1, .62, -.02, 1.2, 0, 0x262b2c).rotateZ(.06), box(.03, .2, .46, .33, .98, 0, 0x3b4143), box(.06, .035, .4, .37, .92, 0, 0x8b9092), box(.012, .34, .42, .335, .55, 0, 0x2f5f74), box(.012, .1, .42, .336, .78, 0, 0xc6cac6)]);
}
function can() {
  const out = [tube([0, .05, 0], [0, .86, 0], .235, 0x101213, .27, 18), tint(new THREE.TorusGeometry(.3, .025, 6, 24).rotateX(Math.PI / 2).translate(0, .9, 0), 0x202426), tint(new THREE.TorusGeometry(.26, .018, 5, 24).rotateX(Math.PI / 2).translate(0, .06, 0), 0x202426)];
  for (let i = 0; i < 20; i++) { const a = i / 20 * Math.PI * 2, C = Math.cos(a), S = Math.sin(a); out.push(tube([C * .265, .05, S * .265], [C * .305, .9, S * .305], .016, 0x24292b, .016, 4)); }
  return merge(out);
}
function bench() {
  const k = 0x1f2325, out = []; for (let i = 0; i < 6; i++) out.push(box(.055, .025, 1.65, -.17 + i * .075, .45, 0, k)); for (let i = 0; i < 6; i++) out.push(box(.022, .05, 1.65, -.235 - i * .017, .53 + i * .07, 0, k));
  for (const z of [-.72, 0, .72]) out.push(box(.46, .035, .05, 0, .43, z, k), tube([-.2, .43, z], [-.33, .93, z], .02, k, .02, 6), tube([-.17, .43, z], [-.24, 0, z], .02, k, .02, 6), tube([.19, .43, z], [.24, 0, z], .02, k, .02, 6));
  for (const z of [-.8, .8]) out.push(box(.42, .03, .05, .02, .66, z, k), tube([.21, .66, z], [.21, .44, z], .016, k, .016, 6)); return merge(out);
}
function cabinet() { const k = 0x202425; return merge([box(.62, .16, .86, 0, .08, 0, 0x9a978f), box(.46, 1.24, .7, 0, .78, 0, k), box(.52, .05, .76, 0, 1.42, 0, 0x2a2f30), box(.012, 1.06, .6, .235, .78, 0, 0x282d2f), box(.03, .14, .03, .25, .8, .24, 0x8d9294), box(.013, .16, .22, .238, 1.12, -.1, 0xd7d4c4)]); }
function mailbox() { const b = 0x24477f; return merge([box(.5, .86, .54, 0, .7, 0, b), tint(new THREE.CylinderGeometry(.25, .25, .54, 20, 1, false, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2).translate(0, 1.13, 0), b), box(.02, .16, .42, .255, 1.05, 0, 0x1b3664), box(.012, .2, .36, .256, .72, 0, 0xd9dcdf), ...[-1, 1].flatMap(x => [-1, 1].map(z => box(.05, .28, .05, x * .21, .14, z * .22, b)))]); }
function meter() { return merge([tube([0, 0, 0], [0, 1.1, 0], .03, 0x7e8486, .03, 10), box(.11, .24, .17, 0, 1.22, 0, 0x3a4144), tint(new THREE.CylinderGeometry(.085, .085, .11, 16, 1, false, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2).rotateY(Math.PI / 2).translate(0, 1.34, 0), 0x3a4144), box(.01, .07, .11, .058, 1.32, 0, 0x9fb0a4)]); }
/** A wooden pole with a cross-arm that points over the street, and perhaps a transformer. */
function pole(load) {
  const wood = 0x5a4a3b, out = [tube([0, 0, 0], [0, 10.7, 0], .17, wood, .115, 12), box(2.3, .11, .09, 0, 9.92, .13, wood), tube([-.7, 9.9, .13], [0, 9.3, .1], .018, 0x55595b, .018, 5), tube([.7, 9.9, .13], [0, 9.3, .1], .018, 0x55595b, .018, 5), box(.07, .3, .14, .17, 6.58, 0, 0x2b2e30), box(.03, 2.6, .05, .16, 1.5, .03, 0x6a6e70)];
  for (const x of [-.95, .35, .95]) out.push(tube([x, 9.97, 0], [x, 10.12, 0], .045, 0x8a8f90, .03, 8)); out.push(tube([.13, 8.5, 0], [.2, 8.5, 0], .04, 0x8a8f90, .04, 8));
  if (load) out.push(tube([.1, 7.35, .42], [.1, 8.3, .42], .24, 0x8b9294, .24, 16), box(.12, .1, .4, .02, 8.05, .2, 0x55595b), ball(.24, .1, 8.3, .42, 0x8b9294, 1, .25, 1), tube([.1, 8.33, .42], [.1, 8.52, .42], .035, 0x6b4a3a, .03, 8), tube([.1, 8.5, .42], [.35, 9.97, .06], .01, 0x1a1b1c, .01, 4)); return merge(out);
}

// ------------------------------------------------------------------ pictures; each is drawn from −1 to 1
const disc = (g, r, c) => { g.fillStyle = c; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill(); }, ring = (g, r, w, c) => { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke(); };
const cover = (g, inner) => { disc(g, 1, '#3a3b3b'); disc(g, .93, '#1b1b1b'); disc(g, .89, '#55534f'); inner(); ring(g, .86, .05, '#6d6a65'); disc(g, .05, '#151515'); };
const arrow = parts => g => { g.fillStyle = g.strokeStyle = 'rgba(205,205,199,.86)'; g.lineWidth = .17; for (const [x0, y0, x1, y1, tip] of parts) { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); if (!tip) continue; const a = Math.atan2(y1 - y0, x1 - x0), C = Math.cos(a), S = Math.sin(a), at = (u, v) => [x1 + C * u - S * v, y1 + S * u + C * v]; g.beginPath(); g.moveTo(...at(.42, 0)); g.lineTo(...at(-.05, .3)); g.lineTo(...at(-.05, -.3)); g.fill(); } };
const LIDS = [
  g => cover(g, () => { g.fillStyle = '#34332f'; for (let i = -9; i < 10; i++) for (let j = -9; j < 10; j++) if (Math.hypot(i, j) < 8.7) g.fillRect(i * .092 - .028, j * .092 - .028, .056, .056); }),
  g => cover(g, () => { for (let r = .18; r < .85; r += .15) ring(g, r, .06, '#32312e'); g.strokeStyle = '#55534f'; g.lineWidth = .05; for (let a = 0; a < 6.2; a += .785) { g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * .86, Math.sin(a) * .86); g.stroke(); } }),
  g => cover(g, () => { g.fillStyle = '#2f2e2b'; for (let r = .22; r < .8; r += .13) for (let a = 0, n = Math.round(r * 34); a < n; a++) { g.save(); g.rotate(a / n * 6.283 + r * 9); g.fillRect(r, -.03, .08, .06); g.restore(); } }),
  g => { g.fillStyle = '#3d3d3b'; g.fillRect(-1, -1, 2, 2); g.fillStyle = '#5b5853'; g.fillRect(-.93, -.93, 1.86, 1.86); g.fillStyle = '#070707'; for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) g.fillRect(-.84 + i * .287, -.84 + j * .287, .21, .21); },
  g => { disc(g, 1, '#222'); disc(g, .86, '#5c5954'); g.fillStyle = '#2a2927'; g.fillRect(-.5, -.1, 1, .2); },
  g => { g.fillStyle = '#7b4136'; g.fillRect(-1, -1, 2, 2); g.strokeStyle = '#54302a'; g.lineWidth = .02; g.strokeRect(-.985, -.985, 1.97, 1.97); for (let i = 0; i < 11; i++) for (let j = 0; j < 22; j++) { g.save(); g.translate(-.91 + i * .182, -.955 + j * .091); g.fillStyle = '#5c3029'; g.beginPath(); g.ellipse(.008, .006, .062, .03, 0, 0, 7); g.fill(); g.fillStyle = '#935548'; g.beginPath(); g.ellipse(0, -.003, .045, .021, 0, 0, 7); g.fill(); g.restore(); } },
  arrow([[0, .95, 0, -.45, 1]]), arrow([[.25, .95, .25, -.25], [.33, -.25, -.3, -.25, 1]]), arrow([[-.25, .95, -.25, -.25], [-.33, -.25, .3, -.25, 1]]),
  arrow([[.2, .95, .2, -.45, 1], [.2, .25, -.4, .25, 1]]), arrow([[-.2, .95, -.2, -.45, 1], [-.2, .25, .4, .25, 1]])
];
const RED = '#b3202a', INK = '#16181a', PALE = '#eef0ee', board = (g, w, h, back = PALE, edge = INK) => { g.fillStyle = back; g.beginPath(); g.roundRect(-w, -h, w * 2, h * 2, .09); g.fill(); g.strokeStyle = edge; g.lineWidth = .035; g.beginPath(); g.roundRect(-w + .05, -h + .05, w * 2 - .1, h * 2 - .1, .06); g.stroke(); };
const words = (g, list) => { for (const [t, y, size, c = INK, w = 1.3] of list) { g.save(); g.translate(0, y); g.scale(.01, .01); g.font = `700 ${size * 100}px "Helvetica Neue", Arial, sans-serif`; g.fillStyle = c; g.fillText(t, 0, 0, w * 100); g.restore(); } };
const line = (g, pts, w, c = INK) => { g.strokeStyle = c; g.lineWidth = w; g.lineJoin = 'round'; g.beginPath(); pts.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](...p)); g.stroke(); }, tip = (g, x, y, a, s, c = INK) => { g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = c; g.beginPath(); g.moveTo(s, 0); g.lineTo(-s * .5, s * .8); g.lineTo(-s * .5, -s * .8); g.fill(); g.restore(); };
const ban = g => { ring(g, .72, .13, RED); line(g, [[-.5, -.5], [.5, .5]], .13, RED); }, limit = n => [.6, .75, g => { board(g, .8, 1); words(g, [['SPEED', -.7, .36], ['LIMIT', -.36, .36], [n, .32, .98]]); }];
const way = s => [.9, .3, g => { g.fillStyle = INK; g.fillRect(-1, -.333, 2, .666); g.fillStyle = PALE; g.beginPath(); for (const [i, [x, y]] of [[-.93, -.1], [.45, -.1], [.45, -.27], [.95, 0], [.45, .27], [.45, .1], [-.93, .1]].entries()) g[i ? 'lineTo' : 'moveTo'](x * s, y); g.fill(); words(g, [['ONE WAY', .012, .2, INK, 1.2]]); }];
const walker = g => { g.fillStyle = INK; g.beginPath(); g.arc(.06, -.5, .1, 0, 7); g.fill(); line(g, [[.03, -.36], [-.02, .06]], .17); line(g, [[-.02, .04], [.2, .3], [.24, .56]], .1); line(g, [[-.03, .04], [-.14, .32], [-.34, .52]], .1); line(g, [[.04, -.32], [.26, -.1], [.36, -.14]], .07); line(g, [[0, -.32], [-.22, -.12], [-.2, .06]], .07); };
/** Width and height in metres, and how to draw it; the order is that of SIGNS in tools/things.py, with the bus stop last. */
const SIGNS = [
  [.75, .75, g => { const o = r => { g.beginPath(); for (let i = 0; i < 8; i++) g.lineTo(Math.cos(i * Math.PI / 4 + .3927) * r, Math.sin(i * Math.PI / 4 + .3927) * r); g.closePath(); }; g.fillStyle = PALE; o(1.05); g.fill(); g.fillStyle = RED; o(.99); g.fill(); words(g, [['STOP', .03, .72, PALE, 1.6]]); }],
  [.75, .75, g => { board(g, 1, 1, PALE, PALE); disc(g, .92, RED); g.fillStyle = PALE; g.fillRect(-.68, -.13, 1.36, .26); words(g, [['DO NOT', -.42, .27, PALE, 1.1], ['ENTER', .44, .27, PALE, 1.1]]); }],
  way(-1), way(1), [.45, .6, g => { board(g, .75, 1); words(g, [['NO', -.64, .4], ['TURN', -.24, .4], ['ON', .16, .4], ['RED', .62, .46, RED]]); }],
  [.75, .75, g => { g.save(); g.rotate(Math.PI / 4); g.fillStyle = '#c6dc2a'; g.fillRect(-.7, -.7, 1.4, 1.4); g.strokeStyle = INK; g.lineWidth = .03; g.strokeRect(-.65, -.65, 1.3, 1.3); g.restore(); walker(g); }],
  [.6, .6, g => { board(g, 1, 1); line(g, [[.25, .5], [.25, -.12], [-.2, -.12]], .15); tip(g, -.3, -.12, Math.PI, .26); ban(g); }], [.6, .6, g => { board(g, 1, 1); line(g, [[-.25, .5], [-.25, -.12], [.2, -.12]], .15); tip(g, .3, -.12, 0, .26); ban(g); }],
  [.6, .6, g => { board(g, 1, 1); line(g, [[.28, .5], [.28, -.2], [.2, -.34], [-.1, -.34], [-.2, -.2], [-.2, .15]], .14); tip(g, -.2, .25, Math.PI / 2, .25); ban(g); }],
  [.3, .45, g => { board(g, .667, 1, PALE, RED); g.save(); g.translate(0, -.36); g.scale(.62, .62); words(g, [['P', .04, .95]]); ban(g); g.restore(); words(g, [['NO PARKING', .3, .2, RED, 1.1], ['ANY TIME', .56, .2, RED, 1.1]]); }],
  [.3, .45, g => { board(g, .667, 1, PALE, '#1d6b43'); words(g, [['2', -.5, .72, '#1d6b43'], ['HOUR', -.1, .27, '#1d6b43', 1.1], ['PARKING', .18, .22, '#1d6b43', 1.1], ['8AM–6PM', .46, .19, '#1d6b43', 1.1], ['MON–SAT', .7, .17, '#1d6b43', 1.1]]); }],
  limit('20'), limit('25'), limit('30'),
  [.8, .8, g => { const t = (s, c) => { g.fillStyle = c; g.beginPath(); g.moveTo(-s, -.8 * s - .02); g.lineTo(s, -.8 * s - .02); g.lineTo(0, .92 * s); g.fill(); }; t(1, RED); t(.62, PALE); words(g, [['YIELD', -.3, .25, RED, .8]]); }],
  [.45, .6, g => { board(g, .75, 1); line(g, [[-.1, .75], [-.1, .25], [.32, -.2], [.32, -.5]], .15); tip(g, .32, -.58, -Math.PI / 2, .24); g.fillStyle = INK; g.beginPath(); g.arc(-.32, -.35, .16, 0, 7); g.fill(); }],
  [.6, .6, g => { board(g, 1, 1); g.fillStyle = INK; g.fillRect(-.52, -.32, .66, .5); g.fillRect(.18, -.12, .32, .3); for (const x of [-.34, .32]) { g.beginPath(); g.arc(x, .22, .12, 0, 7); g.fill(); } ban(g); }],
  [.45, .6, g => { board(g, .75, 1); g.save(); g.translate(0, -.2); for (const x of [-.32, .32]) { g.strokeStyle = INK; g.lineWidth = .06; g.beginPath(); g.arc(x, .15, .22, 0, 7); g.stroke(); } line(g, [[-.32, .15], [-.12, -.22], [.2, -.22], [.32, .15]], .06); line(g, [[-.12, -.22], [0, .15], [.2, -.22]], .06); line(g, [[-.32, .15], [0, .15]], .06); g.restore(); words(g, [['BIKE', .4, .27, INK, 1.2], ['LANE', .7, .27, INK, 1.2]]); }],
  [.45, .6, g => { board(g, .75, 1, PALE, '#26364c'); g.fillStyle = '#26364c'; g.beginPath(); g.roundRect(-.45, -.72, .9, .72, .1); g.fill(); g.fillStyle = PALE; g.fillRect(-.36, -.6, .72, .32); for (const x of [-.27, .27]) { g.beginPath(); g.arc(x, -.12, .07, 0, 7); g.fill(); } g.fillStyle = '#26364c'; g.fillRect(-.38, 0, .16, .1); g.fillRect(.22, 0, .16, .1); words(g, [['BUS', .38, .34, '#26364c'], ['STOP', .72, .3, '#26364c']]); }]
];
