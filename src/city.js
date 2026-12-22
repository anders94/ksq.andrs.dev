// Everything that stands still: ground, kerbs, water, buildings, paint.
import * as THREE from 'three';
import { WALK, WATER, rng } from './map.js';
export { NOISE, GROUND, wall, flat, tess };
import { shared } from './sky.js';

const NOISE = `
  float h21(vec2 p){ p = mod(p, 512.); p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + 1.), f.x), f.y); }`;

/** Collects triangles, then makes one mesh of them. */
export class Heap {
  constructor(...extra) { this.p = []; this.n = []; this.c = []; this.i = []; this.extra = extra; for (const [k] of extra) this[k] = []; this.count = 0; }
  v(x, y, z, nx, ny, nz, c, ...e) {
    this.p.push(x, y, z); this.n.push(nx, ny, nz); this.c.push(c.r, c.g, c.b);
    this.extra.forEach(([k], j) => this[k].push(...e[j])); return this.count++;
  }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  mesh(mat) {
    const g = new THREE.BufferGeometry(), f = (a, n) => new THREE.BufferAttribute(new Float32Array(a), n);
    g.setAttribute('position', f(this.p, 3)); g.setAttribute('normal', f(this.n, 3)); g.setAttribute('color', f(this.c, 3));
    for (const [k, n] of this.extra) g.setAttribute(k, f(this[k], n));
    g.setIndex(this.i); g.computeBoundingSphere();
    return new THREE.Mesh(g, mat);
  }
}

/** Triangles for an area with holes, all facing up. */
function flat(rings) {
  const v = rings.map(r => r.map(([x, z]) => new THREE.Vector2(x, z))), pts = rings.flat();
  const tri = THREE.ShapeUtils.triangulateShape(v[0], v.slice(1));
  for (const t of tri) {
    const [a, b, c] = t.map(i => pts[i]);
    if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0) t.reverse();
  }
  return { pts, tri };
}

/** Cuts the triangles smaller wherever their edges cross a slope, and calls out with each. Edges are judged by
    themselves, so two triangles that share one cut it alike and no gap opens between them. */
function tess(pts, tri, steep, out) {
  const go = (a, b, c, n) => {
    const e = [[a, b, c], [b, c, a], [c, a, b]].map(([p, q, r]) => [Math.hypot(p[0] - q[0], p[1] - q[1]), p, q, r]).filter(([l, p, q]) => l > 5 && steep(p, q)).sort((p, q) => q[0] - p[0])[0];
    if (!e || n > 60) return out(a, b, c); const [, p, q, r] = e, m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; go(p, m, r, n + 1); go(m, q, r, n + 1);
  };
  for (const t of tri) go(pts[t[0]], pts[t[1]], pts[t[2]], 0);
}
const GROUND = { road: [0, 0x4b4d50], brick: [1, 0x8d5e4c], concrete: [2, 0x9d9b95], path: [3, 0x7d7b77], plaza: [4, 0x99948a], lot: [0, 0x55575a], pitch: [6, 0x557a45], grass: [6, 0x5f7440], yard: [7, 0x85847a], bed: [3, 0x57524c] };

export function ground(map) {
  const out = new THREE.Group(), heap = new Heap(['kind', 1]);
  const touch = (a, b) => map.ramps.some(({ box: [x0, z0, x1, z1] }) => Math.max(a[0], b[0]) > x0 && Math.min(a[0], b[0]) < x1 && Math.max(a[1], b[1]) > z0 && Math.min(a[1], b[1]) < z1);
  for (const k in map.ground) {
    if (k === 'water') continue;
    const [kind, hex] = GROUND[k], c = new THREE.Color(hex), y = k === 'road' ? 0 : WALK;
    for (const rings of map.ground[k]) {
      const { pts, tri } = flat(rings), at = heap.count;
      if (!rings.some(r => r.some((p, i) => touch(p, r[(i + 1) % r.length])))) { // the streets are one shape with the blocks as holes
        for (const [x, z] of pts) heap.v(x, y, z, 0, 1, 0, c, [kind]);
        for (const t of tri) heap.i.push(at + t[0], at + t[1], at + t[2]); continue;
      }
      tess(pts, tri, touch, (...abc) => { // what lies under a bridge stays down
        const low = map.under((abc[0][0] + abc[1][0] + abc[2][0]) / 3, (abc[0][1] + abc[1][1] + abc[2][1]) / 3);
        heap.i.push(...abc.map(([x, z]) => heap.v(x, y + (low ? 0 : map.rise(x, z)), z, 0, 1, 0, c, [kind])));
      });
    }
  }
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .93 });
  mat.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float kind; varying float vKind; varying vec3 vAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvKind = kind; vAt = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vKind; varying vec3 vAt; ${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 q = vAt.xz; float k = floor(vKind + .5), px = length(fwidth(q)), near = 1. - smoothstep(.02, .12, px), fine = 1. - smoothstep(.004, .012, px), mid = 1. - smoothstep(.008, .03, px);
        float big = vn(q * .07) * .6 + vn(q * .31) * .4, grain = .5 + (vn(q * 41.) - .5) * mid * .7 + (vn(q * 137.) - .5) * fine * .6 + (vn(q * 6.) - .5) * .25;
        if (k < .5) { // asphalt: worn, patched, with sealed cracks
          diffuseColor.rgb *= .8 + big * .34 + (grain - .5) * .34;
          float patchy = step(.8, h21(floor(q * vec2(.09, .13) + vn(q * .05) * .4))); diffuseColor.rgb *= 1. - patchy * .14;
          float crack = abs(vn(q * .23 + vn(q * 2.6) * .16 + vn(q * 11.) * .03) - .5) + step(vn(q * .06 + 9.), .55); diffuseColor.rgb *= 1. - (1. - smoothstep(0., .0025 + px * .12, crack)) * .3 * (1. - smoothstep(.02, .1, px));
        } else if (k < 1.5) { // brick, in running bond
          vec2 b = q * vec2(4.6, 9.2); b.x += .5 * mod(floor(b.y), 2.); vec2 f = fract(b);
          float joint = max(1. - smoothstep(.02, .1, min(f.x, 1. - f.x) * .9), 1. - smoothstep(.04, .16, min(f.y, 1. - f.y)));
          diffuseColor.rgb *= mix(.94, (.75 + h21(floor(b)) * .5) * (1. - joint * .35), near) * (.85 + big * .3);
        } else if (k < 2.5 || (k > 3.5 && k < 4.5)) { // concrete, cast in squares
          float size = k < 3. ? 1.5 : .9; vec2 f = abs(fract(q / size) - .5) * size, i = floor(q / size);
          float joint = smoothstep(size * .5 - .022 - px, size * .5 - .006, max(f.x, f.y)) * (1. - smoothstep(.05, .3, px));
          diffuseColor.rgb *= (.86 + h21(i) * .12 + big * .14 + (grain - .5) * .16) * (1. - joint * .4);
        } else if (k < 3.5) diffuseColor.rgb *= .84 + big * .26 + (grain - .5) * .2;
        else { // grass, with fallen leaves; yards are grass and paving by turns
          float g = vn(q * 2.3) * .5 + vn(q * 9.) * .5, green = k > 6.5 ? smoothstep(.42, .58, vn(q * .045 + 31.)) : 1.;
          vec3 lawn = (k > 6.5 ? vec3(.105, .15, .052) : diffuseColor.rgb) * (.62 + g * .5 + (grain - .5) * .5);
          vec2 lq = q * 9. + vn(q * 3.) * 2., li = floor(lq); float leaf = step(.93, h21(li)) * (1. - smoothstep(.18, .3, length((fract(lq) - .5) * vec2(1., 1.7)))) * near; lawn = mix(lawn, vec3(.42, .2, .05), leaf * .8);
          diffuseColor.rgb = mix(diffuseColor.rgb * (.8 + big * .3 + (grain - .5) * .15), lawn, green);
        }`);
  };
  out.userData.mat = mat; const m = heap.mesh(mat); m.receiveShadow = true; m.matrixAutoUpdate = false; out.add(m);

  // Granite kerbs.
  const kerb = new Heap(), granite = new THREE.Color(0x9b9a97);
  for (const l of map.kerbs) wall(kerb, l, 0, WALK, granite, map.lowly);
  // Sea walls and the sides of bridges.
  const stone = new Heap(), block = new THREE.Color(0x8b8378);
  for (const l of map.shores) wall(stone, l, WATER - 1, WALK, block);
  for (const l of map.decks) wall(stone, l, WATER - 1, WALK, block);
  const rough = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .9, side: THREE.DoubleSide });
  out.add(kerb.mesh(rough));
  const sm = rough.clone(), decky = stone.mesh(sm);
  sm.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vAt; ${NOISE}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\nvec2 b = vec2((vAt.x + vAt.z) * .8, vAt.y * 2.); b.x += .5 * mod(floor(b.y), 2.); diffuseColor.rgb *= .7 + h21(floor(b)) * .35; diffuseColor.rgb *= smoothstep(-3.4, -1.2, vAt.y) * .6 + .4;');
  };
  out.add(decky, railings(map));

  // The land past the edge of the map.
  const rest = new THREE.Mesh(new THREE.CircleGeometry(9000, 48).rotateX(-Math.PI / 2), out.userData.haze = new THREE.MeshBasicMaterial({ fog: false }));
  rest.position.y = WATER - 1.5; out.add(rest);
  // Seen from above, the edges of the map go under in mist.
  const [x0, z0, x1, z1] = map.box, X = (x0 + x1) / 2, Z = (z0 + z1) / 2, w = (x1 - x0) / 2, d = (z1 - z0) / 2;
  const mist = out.userData.mist = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2).translate(X, 26, Z), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { col: { value: out.userData.haze.color }, size: { value: new THREE.Vector2(w, d) }, mid: { value: new THREE.Vector2(X, Z) } },
    vertexShader: 'varying vec2 p; uniform vec2 mid; void main(){ p = position.xz - mid; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec2 p; uniform vec2 size; uniform vec3 col; ${NOISE} void main(){ vec2 e = size - abs(p); float a = min(e.x, e.y) + (vn(p * .012) - .5) * 110.; gl_FragColor = vec4(col, 1. - smoothstep(10., 210., a));\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}` }));
  mist.renderOrder = 5; out.add(mist);
  return out;
}

/** A wall along a line, from y0 to y1 above the ground, or above what base says. */
function wall(heap, l, y0, y1, c, base) {
  if (base) l = finer(l);
  for (let i = 1; i < l.length; i++) {
    const [ax, az] = l[i - 1], [bx, bz] = l[i], ha = base ? base(ax, az) : 0, hb = base ? base(bx, bz) : 0, d = Math.hypot(bx - ax, bz - az) || 1, nx = (bz - az) / d, nz = -(bx - ax) / d;
    heap.quad(heap.v(bx, y0 + hb, bz, nx, 0, nz, c), heap.v(ax, y0 + ha, az, nx, 0, nz, c), heap.v(ax, y1 + ha, az, nx, 0, nz, c), heap.v(bx, y1 + hb, bz, nx, 0, nz, c));
  }
}
export function finer(l, most = 5) {
  const out = [l[0]];
  for (let i = 1; i < l.length; i++) { const [ax, az] = l[i - 1], [bx, bz] = l[i], n = Math.ceil(Math.hypot(bx - ax, bz - az) / most); for (let k = 1; k <= n; k++) out.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]); }
  return out;
}

function railings(map) {
  const heap = new Heap(), c = new THREE.Color(0x4b5358);
  for (const l of [...map.decks, ...map.rails]) fence(heap, l, c);
  const m = heap.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55, metalness: .4, side: THREE.DoubleSide }));
  return m;
}
export function fence(heap, l, c, base = () => 0) {
    if (base.length) l = finer(l);
    for (const y of [.45, .8, 1.15]) wall(heap, l, WALK + y - .03, WALK + y + .03, c, base.length ? base : null);
    for (let i = 1, left = 0; i < l.length; i++) {
      const [ax, az] = l[i - 1], [bx, bz] = l[i], d = Math.hypot(bx - ax, bz - az); if (!d) continue;
      const ux = (bx - ax) / d, uz = (bz - az) / d;
      for (let s = left; s < d; s += 2.2) { const x = ax + ux * s, z = az + uz * s; const h = base(x, z) + WALK; wall(heap, [[x - ux * .04, z - uz * .04], [x + ux * .04, z + uz * .04]], h, h + 1.2, c); wall(heap, [[x - uz * .04, z + ux * .04], [x + uz * .04, z - ux * .04]], h, h + 1.2, c); left = s + 2.2; }
      left -= d;
    }
}

export function water(map) {
  const heap = new Heap(), c = new THREE.Color(0x1f3a42);
  for (const rings of map.ground.water) {
    const { pts, tri } = flat(rings), at = heap.count;
    for (const [x, z] of pts) heap.v(x, WATER, z, 0, 1, 0, c);
    for (const t of tri) heap.i.push(at + t[0], at + t[1], at + t[2]);
  }
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .12, metalness: 0, envMapIntensity: 1.2 });
  mat.onBeforeCompile = s => {
    s.uniforms.uTime = shared.uTime;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vAt; uniform float uTime; ${NOISE}
      float wave(vec2 p){ return vn(p * .35 + uTime * .35) * .5 + vn(p * vec2(1.1, .8) - uTime * vec2(.5, .3)) * .3 + vn(p * 2.9 + uTime * vec2(-.7, .9)) * .14; }`)
      .replace('#include <normal_fragment_maps>', `
        vec2 q = vAt.xz; float px = length(fwidth(q)), e = .12 + px, w = wave(q), calm = 1. / (1. + px * 1.3);
        normal = normalize((viewMatrix * vec4(normalize(vec3((w - wave(q + vec2(e, 0))) / e * .32 * calm, 1., (w - wave(q + vec2(0, e))) / e * .32 * calm)), 0.)).xyz);`);
  };
  return heap.mesh(mat);
}

// ------------------------------------------------------------------ buildings
const WALLS = [[0xb9b4a6, 0x8fa0a6, 0xc9c2ae, 0x9b8f7c, 0x7f8c80, 0xd4d1c8, 0xa7765a], [0x8a4b3b, 0x9b5a44, 0x7b4437, 0xa26b52, 0x8c5f4d], [0xc4bdae, 0xb9b2a2, 0xcdc6b6], [0x8fa3ae, 0x7d929c, 0x9fb0b4], [0xa6a198, 0x97938b, 0xb0aaa0], [0xb4bac0, 0xa59c90, 0x8b9298, 0xb98f6d]];
const BAY = [2.7, 2.9, 3.4, 1.6, 3.1, 1.9], FLOOR = [3, 3.5, 4, 3.9, 3.8, 3.9];

export function facade() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .85 });
  mat.onBeforeCompile = s => {
    s.uniforms.uNight = shared.uNight;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 cell; attribute vec3 look; varying vec4 vCell; varying vec3 vLook; varying vec3 vAt; varying vec3 vN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCell = cell; vLook = look; vAt = position; vN = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec4 vCell; varying vec3 vLook; varying vec3 vAt; varying vec3 vN; uniform float uNight; ${NOISE}
      float glass, lampy; vec3 inside;
      float span(float x, float a, float b, float w){ return smoothstep(a - w, a + w, x) - smoothstep(b - w, b + w, x); }
      // What is behind a window: a plain room as deep as it is wide, seen by looking along the ray to its nearest wall.
      vec3 room(vec2 f, vec2 size, vec3 ray, float seed){
        vec3 p = vec3(f * size, 0.), box = vec3(size, 5.), t = (step(0., ray) * box - p) / (ray + sign(ray) * 1e-4 + 1e-5);
        float d = min(t.x, min(t.y, t.z)); vec3 a = p + ray * d;
        vec3 c = mix(vec3(.62, .57, .49), vec3(.42, .5, .55), h21(vec2(seed, 3.1)));
        if (d == t.y) c = ray.y > 0. ? vec3(.8) + step(.7, fract(a.z * .5)) * step(abs(a.x / size.x - .5), .3) * 1.6 : vec3(.25, .2, .16);
        else if (d == t.z) c *= .6 + .6 * step(.5, h21(floor(a.xy * vec2(1.3, 1.1)) + seed));
        return c * (1.1 - a.z * .13);
      }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        glass = 0.; lampy = 0.; inside = vec3(0.);
        float st = floor(vLook.x + .5), seed = vLook.y, wear = vn(vAt.xz * .23 + vAt.y * .11) * .5 + vn(vec2(vAt.x + vAt.z, vAt.y * .4) * 1.7) * .5;
        if (st < -.5) diffuseColor.rgb *= .78 + .3 * vn(vAt.xz * .4) + .12 * h21(floor(vAt.xz * 1.4)); // roofs
        else {
          vec2 size = vCell.zw, c = vCell.xy, f = fract(c), id = floor(c), w = fwidth(c) * .75 + .002;
          float u = c.x * size.x, y = c.y * size.y, base = step(c.y, 1.) * step(vLook.z, .5), px = length(fwidth(vec2(u, y))), near = 1. - smoothstep(.01, .06, px);
          if (st < .5) diffuseColor.rgb *= 1. - .24 * near * smoothstep(.75, .98, fract(y * 7.)); // clapboard
          else if (st < 1.5) { vec2 b = vec2(u * 4.4, y * 13.); b.x += .5 * mod(floor(b.y), 2.); vec2 g = fract(b);
            float j = max(smoothstep(.9, .97, g.x), smoothstep(.8, .92, g.y)); diffuseColor.rgb *= mix(1., (.82 + h21(floor(b)) * .36) * (1. + j * .3), near); }
          else if (st < 2.5) diffuseColor.rgb *= 1. - .16 * near * step(.965, max(fract(u / 1.2), fract(y / .8)));
          else if (st > 3.5 && st < 4.5) diffuseColor.rgb *= 1. - .1 * near * step(.98, max(fract(u / 2.4), fract(y / 1.9)));
          diffuseColor.rgb *= .84 + wear * .28;
          vec4 o = st < .5 ? vec4(.32, .68, .26, .78) : st < 1.5 ? vec4(.26, .74, .24, .8) : st < 2.5 ? vec4(.2, .8, .16, .84) : st < 3.5 ? vec4(.03, .97, .04, .8) : st < 4.5 ? vec4(.1, .9, .3, .84) : vec4(.05, .95, .24, .92);
          float shop = base * step(.5, st) * step(.35, h21(vec2(seed, 7.))); if (shop > .5) o = vec4(.06, .94, .13, .82);
          float has = step(.1, size.x) * (1. - step(.5, base) * step(st, .5) * step(.86, h21(id + seed)));
          glass = span(f.x, o.x, o.y, w.x) * span(f.y, o.z, o.w, w.y) * has;
          float edge = span(f.x, o.x - .07 / max(size.x, .1), o.y + .07 / max(size.x, .1), w.x) * span(f.y, o.z - .09 / size.y, o.w + .07 / size.y, w.y) * has;
          diffuseColor.rgb = mix(diffuseColor.rgb, st < 1.5 ? vec3(.62, .6, .55) : diffuseColor.rgb * .55, (edge - glass) * .8);
          // Bars between the panes.
          float mid = st < 2.5 ? max(1. - smoothstep(.0, .03 + w.y, abs(f.y - (o.z + o.w) * .5)), 0.) : 1. - smoothstep(.0, .015 + w.x, abs(f.x - .5));
          glass *= 1. - mid * .75 * (1. - smoothstep(.05, .3, px));
          float r = h21(id + seed), on = step(1. - (.12 + uNight * .38 + shop * .5), r);
          vec3 t = normalize(cross(vec3(0, 1, 0), vN)), v = normalize(vAt - cameraPosition), ray = vec3(-dot(v, t), v.y, -dot(v, vN));
          vec3 rm = mix(vec3(.3), room(f, max(size, .5), ray, r * 91.), 1. - smoothstep(.08, .4, px));
          // The top and one side of the opening throw a shadow on the pane.
          float shade = smoothstep(0., .1, o.w - f.y) * .5 + .5;
          float blind = step(.6, h21(id * 1.7 + seed)) * step(o.w - (o.w - o.z) * .45 * h21(id * 2.3 + seed), f.y) * (1. - shop);
          inside = mix(rm * (.055 + .1 * on), vec3(.4, .38, .34) * .5, blind) * shade;
          lampy = on * glass * (.05 + uNight) * (1. - blind * .6);
          vec3 tint = st > 2.5 && st < 3.5 ? vec3(.05, .085, .1) : vec3(.03, .035, .04);
          inside += tint * .5;
          diffuseColor.rgb = mix(diffuseColor.rgb, inside, glass);
          inside = rm * mix(vec3(1., .74, .42), vec3(.92, .95, 1.), step(.55, h21(vec2(seed, id.y))));
          diffuseColor.rgb *= 1. - .3 * (1. - smoothstep(0., 1.2, y)) * step(vLook.z, .5) * (1. - glass);
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .06, glass);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(vLook.x > 4.5 ? .25 : 0., vLook.x > 2.5 && vLook.x < 3.5 ? .3 : .08, glass);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += inside * lampy * .85;')
      // Panes are never quite flat, so each mirrors the sky a little differently.
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (glass > .01) normal = normalize(normal + glass * .035 * (vec3(h21(floor(vCell.xy) + 1.), h21(floor(vCell.xy) + 2.), h21(floor(vCell.xy) + 3.)) - .5));');
  };
  return mat;
}

export function buildings(map) {
  const out = new THREE.Group(), tiles = new Map(), mat = out.userData.mat = facade(), size = 260, col = new THREE.Color(), top = new THREE.Color();
  for (const b of map.buildings) {
    if (b.x) continue;
    const [x, z] = b.r[0][0], key = `${Math.floor(x / size)},${Math.floor(z / size)}`;
    if (!tiles.has(key)) tiles.set(key, new Heap(['cell', 4], ['look', 3]));
    const heap = tiles.get(key), rand = rng(b.d + 1), pal = WALLS[b.s];
    col.set(b.c ?? pal[Math.floor(rand() * pal.length)]); if (b.c !== undefined) { const h = col.getHSL({}); col.setHSL(h.h, h.s * .7, Math.min(.72, h.l)); } else col.offsetHSL(0, 0, (rand() - .5) * .06);
    top.set(b.t ?? [0x6d6b67, 0x8b8a86, 0xb1b0ab, 0x55534f][Math.floor(rand() * 4)]);
    const dome = b.o ? b.o[0] : 0, high = Math.max(b.l + .4, b.h - dome), lift = b.l > .5 ? 1 : 0;
    const floors = Math.max(1, Math.round((high - b.l) / FLOOR[b.s])), fh = (high - b.l) / floors;
    for (const r of b.r) for (let i = 0; i < r.length; i++) {
      const [ax, az] = r[i], [bx, bz] = r[(i + 1) % r.length], d = Math.hypot(bx - ax, bz - az); if (d < .05) continue;
      const nx = (bz - az) / d, nz = -(bx - ax) / d, n = d < 1.3 ? 0 : Math.max(1, Math.round(d / BAY[b.s])), bw = n ? d / n : 0, look = [b.s, b.d % 97, lift];
      heap.quad(heap.v(bx, b.l, bz, nx, 0, nz, col, [n, 0, bw, fh], look), heap.v(ax, b.l, az, nx, 0, nz, col, [0, 0, bw, fh], look),
        heap.v(ax, high, az, nx, 0, nz, col, [0, floors, bw, fh], look), heap.v(bx, high, bz, nx, 0, nz, col, [n, floors, bw, fh], look));
    }
    const plain = [0, 0, 0, 1], roof = [-1, 0, 0];
    const { pts, tri } = flat(b.r), at = heap.count;
    for (const [px, pz] of pts) heap.v(px, high, pz, 0, 1, 0, top, plain, roof);
    for (const t of tri) heap.i.push(at + t[0], at + t[1], at + t[2]);
    if (b.l > .5) { const u = heap.count; for (const [px, pz] of pts) heap.v(px, b.l, pz, 0, -1, 0, col, plain, roof); for (const t of tri) heap.i.push(u + t[2], u + t[1], u + t[0]); }
    if (dome) round(heap, b, high, dome, b.t === undefined ? col : top);
    else if (b.g) gable(heap, b, high, col, top);
    else if (b.h > 9 && b.l < 1) boxes(heap, b, high, rand);
  }
  for (const t of tiles.values()) { const m = t.mesh(mat); m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; out.add(m); }
  // Boston's towers past the edge of the map.
  const far = new Heap(['cell', 4], ['look', 3]);
  map.skyline.forEach(({ ring, h, l }, k) => {
    col.set([0x8195a3, 0x9a948a, 0x6f7f8c, 0xa3907c][k % 4]); let area = 0;
    ring.forEach(([x, z], i) => { const [p, q] = ring[(i + 1) % ring.length]; area += x * q - p * z; });
    const r = area > 0 ? ring : [...ring].reverse(), s = k % 4 === 0 || k % 4 === 2 ? 3 : 2;
    r.forEach(([ax, az], i) => {
      const [bx, bz] = r[(i + 1) % r.length], d = Math.hypot(bx - ax, bz - az) || 1, n = Math.max(1, Math.round(d / 3)), f = Math.round((h - l) / 3.8), c = [d / n, 3.8], look = [s, k % 97, 1], nx = (bz - az) / d, nz = -(bx - ax) / d;
      far.quad(far.v(bx, l, bz, nx, 0, nz, col, [n, 0, ...c], look), far.v(ax, l, az, nx, 0, nz, col, [0, 0, ...c], look), far.v(ax, h, az, nx, 0, nz, col, [0, f, ...c], look), far.v(bx, h, bz, nx, 0, nz, col, [n, f, ...c], look));
    });
    const { pts, tri } = flat([r]), at = far.count; for (const [x, z] of pts) far.v(x, h, z, 0, 1, 0, col, [0, 0, 0, 1], [-1, 0, 0]); for (const t of tri) far.i.push(at + t[0], at + t[1], at + t[2]);
  });
  out.add(out.userData.skyline = far.mesh(mat));
  return out;
}

function centre(r) { let x = 0, z = 0; for (const p of r) { x += p[0]; z += p[1]; } return [x / r.length, z / r.length]; }
function contains(r, x, z) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > z) !== (r[j][1] > z) && x < (r[j][0] - r[i][0]) * (z - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; }

function round(heap, b, y, h, c) {
  const [cx, cz] = centre(b.r[0]), R = Math.min(...b.r[0].map(p => Math.hypot(p[0] - cx, p[1] - cz))), A = 32, E = 10, at = heap.count;
  for (let j = 0; j <= E; j++) for (let i = 0; i <= A; i++) {
    const a = i / A * Math.PI * 2, e = j / E * Math.PI / 2, x = Math.cos(a) * Math.cos(e), z = Math.sin(a) * Math.cos(e), s = Math.sin(e), n = Math.hypot(x, z, s * R / h);
    heap.v(cx + x * R, y + s * h, cz + z * R, x / n, s * R / h / n, z / n, c, [0, 0, 0, 1], [-1, 0, 0]);
  }
  for (let j = 0; j < E; j++) for (let i = 0; i < A; i++) { const p = at + j * (A + 1) + i; heap.quad(p, p + A + 1, p + A + 2, p + 1); }
}

function gable(heap, b, y, wallc, roofc) {
  const [p, q, r, s] = b.g, up = b.u, mid = (a, c) => [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2], e0 = mid(p, s), e1 = mid(q, r), plain = [0, 0, 0, 1];
  const cx = (e0[0] + e1[0]) / 2, cz = (e0[1] + e1[1]) / 2, dark = roofc.clone().multiplyScalar(.7);
  const face = (pts, c, look) => {
    const [a, d, e] = pts.map(v => new THREE.Vector3(...v)), n = d.clone().sub(a).cross(e.clone().sub(a)).normalize();
    if (n.x * (a.x - cx) + n.z * (a.z - cz) + n.y * .01 < 0) { pts.reverse(); n.negate(); }
    const id = pts.map(v => heap.v(...v, n.x, n.y, n.z, c, plain, look));
    for (let i = 2; i < id.length; i++) heap.i.push(id[0], id[i - 1], id[i]);
  };
  const at = (v, h, out = 1.05) => [cx + (v[0] - cx) * out, h, cz + (v[1] - cz) * out], t = y + up, o = y - .12;
  face([at(p, o), at(q, o), at(e1, t), at(e0, t)], dark, [-1, 0, 0]); face([at(r, o), at(s, o), at(e0, t), at(e1, t)], dark, [-1, 0, 0]);
  face([at(p, y, 1), at(e0, t, 1), at(s, y, 1)], wallc, [0, 3, 1]); face([at(q, y, 1), at(e1, t, 1), at(r, y, 1)], wallc, [0, 3, 1]);
}

/** Lift houses and air handlers on the big flat roofs. */
function boxes(heap, b, y, rand) {
  const r = b.r[0]; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const [x, z] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const count = Math.min(5, Math.floor((x1 - x0) * (z1 - z0) / 450)), [p, q] = [r[0], r[1]], a = Math.atan2(q[1] - p[1], q[0] - p[0]), c = new THREE.Color(0x8d9092);
  for (let i = 0; i < count; i++) {
    const x = x0 + rand() * (x1 - x0), z = z0 + rand() * (z1 - z0), w = 2 + rand() * 4, d = 1.5 + rand() * 3, h = 1.4 + rand() * 2.4;
    const ring = [[-w, -d], [w, -d], [w, d], [-w, d]].map(([u, v]) => [x + Math.cos(a) * u - Math.sin(a) * v, z + Math.sin(a) * u + Math.cos(a) * v]);
    if (!ring.every(v => contains(r, ...v)) || b.r.slice(1).some(o => contains(o, x, z))) continue;
    ring.forEach((v, k) => { const n = ring[(k + 1) % 4], l = Math.hypot(n[0] - v[0], n[1] - v[1]), nx = (n[1] - v[1]) / l, nz = -(n[0] - v[0]) / l, look = [-1, 0, 0], f = [0, 0, 0, 1];
      heap.quad(heap.v(...[n[0], y, n[1]], nx, 0, nz, c, f, look), heap.v(v[0], y, v[1], nx, 0, nz, c, f, look), heap.v(v[0], y + h, v[1], nx, 0, nz, c, f, look), heap.v(n[0], y + h, n[1], nx, 0, nz, c, f, look)); });
    const k = ring.map(v => heap.v(v[0], y + h, v[1], 0, 1, 0, c, [0, 0, 0, 1], [-1, 0, 0])); heap.quad(k[3], k[2], k[1], k[0]);
  }
}

// ------------------------------------------------------------------ paint
export function paint(map) {
  const heap = new Heap(), white = new THREE.Color(0xc9c9c4), yellow = new THREE.Color(0xc99a2e), green = new THREE.Color(0x2f7d4f), y = .012;
  let up = 0; const lift = (x, z) => map.hilly(x, z) ? map.base(x, z, up) : 0;
  const strip = (l, off, w, c, dash = 0, gap = 0, h = y) => {
    if (!dash && l.some(p => map.hilly(...p))) l = finer(l);
    let left = 0, on = true;
    for (let i = 1; i < l.length; i++) {
      const [ax, az] = l[i - 1], [bx, bz] = l[i], d = Math.hypot(bx - ax, bz - az); if (d < .01) continue;
      const ux = (bx - ax) / d, uz = (bz - az) / d;
      for (let s = 0; s < d;) {
        const run = dash ? Math.min(d - s, (on ? dash : gap) - left) : d;
        if (on) { const p = (t, o) => { const x = ax + ux * t - uz * o, z = az + uz * t + ux * o; return heap.v(x, h + lift(x, z), z, 0, 1, 0, c); }; heap.quad(p(s, off - w), p(s, off + w), p(s + run, off + w), p(s + run, off - w)); }
        s += run; if (dash && (left += run) >= (on ? dash : gap) - 1e-6) { left = 0; on = !on; }
      }
    }
  };
  for (const { kind, line, up: storey } of map.paint) {
    up = storey;
    if (kind === 0) { strip(line, -.14, .06, yellow); strip(line, .14, .06, yellow); }
    else if (kind === 1) strip(line, 0, .06, white, 3, 6);
    else if (kind === 2) strip(line, 0, .07, white);
    else if (kind === 3) { strip(line, 0, .72, green, 7, 26, .009); symbols(heap, line, white, lift); }
  }
  up = 0;
  for (const l of map.zebra) { // bars along the traffic, side by side across the street
    const [ax, az] = l[0], [bx, bz] = l[l.length - 1], d = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / d, uz = (bz - az) / d;
    for (let s = .5; s < d - .3; s += 1.15) { const x = ax + ux * s, z = az + uz * s; strip([[x + uz * 1.4, z - ux * 1.4], [x - uz * 1.4, z + ux * 1.4]], 0, .28, white); }
  }
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, transparent: true, depthWrite: false });
  mat.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vAt; ${NOISE}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\nfloat worn = vn(vAt.xz * 1.3) * .4 + vn(vAt.xz * 23.) * .6; diffuseColor.a = .93 - .45 * smoothstep(.45, .9, worn);');
  };
  const m = heap.mesh(mat); m.receiveShadow = true; m.renderOrder = 1; return m;
}

/** A bicycle and an arrow, every so often along a lane. */
function symbols(heap, l, c, lift) {
  const [ax, az] = l[0], [bx, bz] = l[l.length - 1], d = Math.hypot(bx - ax, bz - az); if (d < 14) return;
  const ux = (bx - ax) / d, uz = (bz - az) / d, put = (s, segs) => {
    for (const [x0, y0, x1, y1] of segs) {
      const L = Math.hypot(x1 - x0, y1 - y0) || 1, nx = -(y1 - y0) / L * .05, ny = (x1 - x0) / L * .05;
      const id = [[x0 - nx, y0 - ny], [x0 + nx, y0 + ny], [x1 + nx, y1 + ny], [x1 - nx, y1 - ny]].map(([x, f]) => { const X = ax + ux * (s + f) - uz * x, Z = az + uz * (s + f) + ux * x; return heap.v(X, .013 + lift(X, Z), Z, 0, 1, 0, c); });
      const p = id.map(i => [heap.p[i * 3], heap.p[i * 3 + 2]]), turn = (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[1][1] - p[0][1]) * (p[2][0] - p[0][0]);
      turn < 0 ? heap.quad(...id) : heap.quad(...id.reverse());
    }
  };
  const ring = (x, y, r) => Array.from({ length: 10 }, (_, i) => [x + Math.cos(i * .628) * r, y + Math.sin(i * .628) * r, x + Math.cos(i * .628 + .628) * r, y + Math.sin(i * .628 + .628) * r]);
  const bike = [...ring(-.38, 0, .25), ...ring(.38, 0, .25), [-.38, 0, -.15, .5], [-.15, .5, .28, .5], [.38, 0, .25, .7], [-.15, .5, 0, 0], [0, 0, .28, .5], [-.38, 0, 0, 0], [-.25, .62, -.05, .62]];
  for (let s = 8; s < d - 4; s += 60) put(s, [...bike, [0, 1.4, 0, 2.9], [0, 2.9, -.28, 2.4], [0, 2.9, .28, 2.4]]);
}
