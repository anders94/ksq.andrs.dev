// Everything that stands still: ground, kerbs, water, buildings, paint.
import * as THREE from 'three';
import { WALK, WATER, rng } from './map.js';
export { NOISE, GROUND, wall, flat, tess };
import { shared } from './sky.js';
import { carve, creased } from './ramps.js';
import { shade, SURFACE, MIRROR } from './surface.js';

const NOISE = `
  float h21(vec2 p){ p = mod(p, 512.); p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + 1.), f.x), f.y); }`;

/** Collects triangles, then makes one mesh of them. */
export class Heap {
  constructor(...extra) { this.p = []; this.n = []; this.c = []; this.i = []; this.extra = extra; for (const [k] of extra) this[k] = []; this.count = 0; }
  v(x, y, z, nx, ny, nz, c, ...e) {
    this.p.push(x, y, z); this.n.push(nx, ny, nz); this.c.push(c.r, c.g, c.b);
    for (let j = 0; j < e.length; j++) { const to = this[this.extra[j][0]], q = e[j]; if (q.length === 4) to.push(q[0], q[1], q[2], q[3]); else to.push(...q); } return this.count++;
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

/** Cuts a mesh that covers the whole map into squares, so that only those in view are drawn. They share its corners. */
export function squares(mesh, size = 320) {
  const g = mesh.geometry, p = g.attributes.position.array, idx = g.index.array, cells = new Map(), out = new THREE.Group();
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3, k = Math.floor((p[a] + p[b] + p[c]) / 3 / size) * 1009 + Math.floor((p[a + 2] + p[b + 2] + p[c + 2]) / 3 / size);
    let l = cells.get(k); if (!l) cells.set(k, l = []); l.push(idx[i], idx[i + 1], idx[i + 2]);
  }
  for (const l of cells.values()) {
    const part = new THREE.BufferGeometry(), box = new THREE.Box3(), v = new THREE.Vector3(); for (const k in g.attributes) part.setAttribute(k, g.attributes[k]); part.setIndex(l);
    for (const i of l) box.expandByPoint(v.fromArray(p, i * 3)); part.boundingBox = box; part.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const m = new THREE.Mesh(part, mesh.material); m.castShadow = mesh.castShadow; m.receiveShadow = mesh.receiveShadow; m.renderOrder = mesh.renderOrder; m.matrixAutoUpdate = false; out.add(m);
  }
  return out;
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
function tess(pts, tri, steep, out, bend = () => 0) {
  const go = (a, b, c, n) => {
    const e = [[a, b, c], [b, c, a], [c, a, b]].map(([p, q, r]) => [Math.hypot(p[0] - q[0], p[1] - q[1]), p, q, r]).filter(([l, p, q]) => l > 1 && steep(p, q) && (l > 5 || bend(p, q) > .1)).sort((p, q) => q[0] - p[0])[0];
    if (!e || n > 60) return out(a, b, c); const [, p, q, r] = e, m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; go(p, m, r, n + 1); go(m, q, r, n + 1);
  };
  for (const t of tri) go(pts[t[0]], pts[t[1]], pts[t[2]], 0);
}
const GROUND = { road: [0, 0x595a5b], brick: [1, 0x8d5e4c], concrete: [2, 0x9d9b95], path: [3, 0x7d7b77], gravel: [3, 0x6b655c], plaza: [4, 0x99948a], lot: [0, 0x606163], pitch: [6, 0x557a45], grass: [6, 0x5f7440], yard: [7, 0x85847a], bed: [3, 0x57524c] };

export function ground(map) {
  const out = new THREE.Group(), heap = new Heap(['kind', 1]);
  const touch = (a, b) => map.ramps.some(({ box: [x0, z0, x1, z1] }) => Math.max(a[0], b[0]) > x0 && Math.min(a[0], b[0]) < x1 && Math.max(a[1], b[1]) > z0 && Math.min(a[1], b[1]) < z1);
  const known = new Map(), high = (x, z) => { const k = x * 100003 + z; let y = known.get(k); if (y === undefined) known.set(k, y = map.rise(x, z)); return y; }; // asked for again and again
  const bend = (a, b) => Math.abs(high((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) - (high(...a) + high(...b)) / 2); // how far a straight edge misses the ground
  // At a crossing the sidewalk is cut round the ramp, which is of concrete whatever it runs through.
  const cast = new THREE.Color(0xaeaaa0), ramped = ([a, b, c]) => map.dips(Math.min(a[0], b[0], c[0]), Math.min(a[1], b[1], c[1]), Math.max(a[0], b[0], c[0]), Math.max(a[1], b[1], c[1])).size;
  const piece = (abc, kind, c, rise) => carve(map, abc, (poly, slope) => {
    const y = ([x, z]) => WALK + rise(x, z) - (slope ? map.dip(x, z) : 0), n = [0, 1, 0]; let area = 0; // which way it leans, from its corners
    if (slope) { let nx = 0, ny = 0, nz = 0; poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length], a = y(p), b = y(q); nx += (a - b) * (p[1] + q[1]); ny += (p[1] - q[1]) * (p[0] + q[0]); nz += (p[0] - q[0]) * (a + b); }); area = Math.hypot(nx, ny, nz); if (area > 1e-6) { const u = Math.sign(ny) / area; n[0] = nx * u; n[1] = ny * u; n[2] = nz * u; } }
    const at = heap.count; for (const p of poly) heap.v(p[0], y(p), p[1], ...n, slope ? cast : c, [slope ? 9 : kind]); for (let i = 2; i < poly.length; i++) heap.i.push(at, at + i - 1, at + i);
  });
  for (const k in map.ground) {
    if (k === 'water') continue;
    const [kind, hex] = GROUND[k], c = new THREE.Color(hex), y = k === 'road' ? 0 : WALK;
    for (const rings of map.ground[k]) {
      const { pts, tri } = flat(rings), at = heap.count;
      if (!rings.some(r => r.some((p, i) => touch(p, r[(i + 1) % r.length])))) { // the streets are one shape with the blocks as holes
        for (const [x, z] of pts) heap.v(x, y, z, 0, 1, 0, c, [kind]);
        for (const t of tri) { const abc = t.map(i => pts[i]); if (k === 'road' || !ramped(abc)) heap.i.push(at + t[0], at + t[1], at + t[2]); else piece(abc, kind, c, () => 0); } continue;
      }
      tess(pts, tri, touch, (...abc) => { // what lies under a bridge stays down
        const low = map.under((abc[0][0] + abc[1][0] + abc[2][0]) / 3, (abc[0][1] + abc[1][1] + abc[2][1]) / 3), rise = low ? () => 0 : high;
        if (k !== 'road' && ramped(abc)) piece(abc, kind, c, rise); else heap.i.push(...abc.map(([x, z]) => heap.v(x, y + rise(x, z), z, 0, 1, 0, c, [kind])));
      }, bend);
    }
  }
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .93 });
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, shade);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float kind; varying float vKind; varying vec3 vAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvKind = kind; vAt = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vKind; varying vec3 vAt; ${NOISE} ${SURFACE}
      vec4 stuffed;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 q = vAt.xz; float k = floor(vKind + .5), px = length(fwidth(q)), near = 1. - smoothstep(.02, .12, px), fine = 1. - smoothstep(.004, .012, px), mid = 1. - smoothstep(.008, .03, px);
        float big = vn(q * .07) * .6 + vn(q * .31) * .4, grain = .5 + (vn(q * 41.) - .5) * mid * .7 + (vn(q * 137.) - .5) * fine * .6 + (vn(q * 6.) - .5) * .25;
        // The made picture lies under the larger wear: asphalt, brick, or walked-on concrete.
        stuffed = k < .5 ? stuff(q / 2., 2.) : k < 1.5 ? stuff(q.yx / vec2(1.7, 2.6), 0.) : k < 2.5 ? stuff(q / 1.5, 3.) : k < 3.5 || (k > 6.5 && vn(q * .045 + 31.) < .5) ? stuff(q / 2.3, 2.) : k < 4.5 ? stuff(q / .9, 3.) : vec4(1., 0., 0., .95);
        if (k < .5 || (k > 2.5 && k < 3.5)) stuffed.r = mix(stuffed.r, stuff(q.yx / 5.3, 2.).r, .35);
        diffuseColor.rgb *= stuffed.r;
        if (k < .5) { // asphalt: worn, patched, with sealed cracks
          diffuseColor.rgb *= .8 + big * .34 + (grain - .5) * .34;
          float patchy = step(.8, h21(floor(q * vec2(.09, .13) + vn(q * .05) * .4))); diffuseColor.rgb *= 1. - patchy * .14;
          float crack = abs(vn(q * .23 + vn(q * 2.6) * .16 + vn(q * 11.) * .03) - .5) + step(vn(q * .06 + 9.), .55); diffuseColor.rgb *= 1. - (1. - smoothstep(0., .0025 + px * .12, crack)) * .3 * (1. - smoothstep(.02, .1, px));
        } else if (k < 1.5) { // brick, in running bond
          diffuseColor.rgb *= .85 + big * .3;
        } else if (k < 2.5 || (k > 3.5 && k < 4.5)) { // concrete, cast in squares
          float size = k < 3. ? 1.5 : .9; vec2 i = floor(q / size); diffuseColor.rgb *= .86 + h21(i) * .14 + big * .16;
        } else if (k > 8.5) diffuseColor.rgb *= (.84 + big * .22 + (grain - .5) * .16) * (1. - .05 * fine * vn(q * vec2(90., 90.))); // a ramp, one slab
        else if (k < 3.5) diffuseColor.rgb *= .84 + big * .26 + (grain - .5) * .2;
        else { // grass, with fallen leaves; yards are grass and paving by turns
          float g = vn(q * 2.3) * .5 + vn(q * 9.) * .5, green = k > 6.5 ? smoothstep(.42, .58, vn(q * .045 + 31.)) : 1.;
          vec3 lawn = (k > 6.5 ? vec3(.105, .15, .052) : diffuseColor.rgb) * (.62 + g * .5 + (grain - .5) * .5);
          vec2 lq = q * 9. + vn(q * 3.) * 2., li = floor(lq); float leaf = step(.93, h21(li)) * (1. - smoothstep(.18, .3, length((fract(lq) - .5) * vec2(1., 1.7)))) * near; lawn = mix(lawn, vec3(.42, .2, .05), leaf * .8);
          diffuseColor.rgb = mix(diffuseColor.rgb * (.8 + big * .3 + (grain - .5) * .15), lawn, green); stuffed.yz *= 1. - green; stuffed.w = mix(stuffed.w, 1., green);
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(stuffed.w, .5, 1.);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + (viewMatrix * vec4(stuffed.y, 0., stuffed.z, 0.)).xyz * .55);')
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        vec3 shut = shutIn(vAt.xz); float open = (1. - smoothstep(0., .75, shut.r) * .38) * (1. - smoothstep(.12, .62, shut.g) * .45) * (1. - shut.b * .5 * step(vAt.y, 2.));
        reflectedLight.indirectDiffuse *= open; reflectedLight.indirectSpecular *= open * open;`);
  };
  out.userData.mat = mat; const m = heap.mesh(mat); m.receiveShadow = true; out.add(squares(m));

  // Granite kerbs.
  const kerb = new Heap(), granite = new THREE.Color(0x9b9a97);
  for (const l of map.kerbs) wall(kerb, creased(map, l), 0, WALK, granite, map.lowly, map.dip);
  // Sea walls and the sides of bridges.
  const stone = new Heap(), block = new THREE.Color(0x8b8378);
  for (const l of map.shores) wall(stone, l, WATER - 1, WALK, block);
  for (const l of map.decks) wall(stone, l, WATER - 1, WALK, block);
  const rough = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .9, side: THREE.DoubleSide });
  out.add(squares(kerb.mesh(rough)));
  const sm = rough.clone(), decky = stone.mesh(sm);
  sm.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vAt; ${NOISE}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\nvec2 b = vec2((vAt.x + vAt.z) * .8, vAt.y * 2.); b.x += .5 * mod(floor(b.y), 2.); diffuseColor.rgb *= .7 + h21(floor(b)) * .35; diffuseColor.rgb *= smoothstep(-3.4, -1.2, vAt.y) * .6 + .4;');
  };
  out.add(decky, squares(railings(map)));

  // The land past the edge of the map.
  const rest = new THREE.Mesh(new THREE.CircleGeometry(9000, 48).rotateX(-Math.PI / 2), out.userData.haze = new THREE.MeshBasicMaterial({ fog: false, toneMapped: false }));
  rest.position.y = WATER - 1.5; out.add(rest);
  // Seen from above, the edges of the map go under in mist.
  const [x0, z0, x1, z1] = map.box, X = (x0 + x1) / 2, Z = (z0 + z1) / 2, w = (x1 - x0) / 2, d = (z1 - z0) / 2;
  const mist = out.userData.mist = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2).translate(X, 26, Z), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { col: { value: out.userData.haze.color }, size: { value: new THREE.Vector2(w, d) }, mid: { value: new THREE.Vector2(X, Z) } },
    vertexShader: 'varying vec2 p; uniform vec2 mid; void main(){ p = position.xz - mid; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec2 p; uniform vec2 size; uniform vec3 col; ${NOISE} void main(){ vec2 e = size - abs(p); float a = min(e.x, e.y) + (vn(p * .012) - .5) * 110.; gl_FragColor = vec4(col, 1. - smoothstep(10., 210., a)); // the same colour as the haze, which no tone curve touches\n#include <colorspace_fragment>\n}` }));
  mist.renderOrder = 5; out.add(mist);
  return out;
}

/** A wall along a line, from y0 to y1 above the ground, or above what base says; dip says how much is cut off its top. */
function wall(heap, l, y0, y1, c, base, dip = () => 0) {
  if (base) l = finer(l);
  for (let i = 1; i < l.length; i++) {
    const [ax, az] = l[i - 1], [bx, bz] = l[i], ha = base ? base(ax, az) : 0, hb = base ? base(bx, bz) : 0, d = Math.hypot(bx - ax, bz - az) || 1, nx = (bz - az) / d, nz = -(bx - ax) / d;
    heap.quad(heap.v(bx, y0 + hb, bz, nx, 0, nz, c), heap.v(ax, y0 + ha, az, nx, 0, nz, c), heap.v(ax, y1 + ha - dip(ax, az), az, nx, 0, nz, c), heap.v(bx, y1 + hb - dip(bx, bz), bz, nx, 0, nz, c));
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
const WALLS = [[0xb3b0a8, 0xb3b3af, 0xb1b1ad, 0xb3ae9d, 0xa9aeb3, 0xb3a885, 0xada598, 0xa0a5ad, 0xaa9166, 0x919695, 0x758f9e, 0x606964, 0x60646d, 0x756156], [0x8a4b3b, 0x9b5a44, 0x7b4437, 0xa26b52, 0x8c5f4d, 0x84483c, 0x94432f, 0xa0705c], [0xc4bdae, 0xb9b2a2, 0xcdc6b6], [0x8fa3ae, 0x7d929c, 0x9fb0b4], [0xa6a198, 0x97938b, 0xb0aaa0], [0xb4bac0, 0xa59c90, 0x8b9298, 0xb98f6d]];
const BAY = [2.7, 2.9, 3.4, 1.6, 3.1, 1.9], FLOOR = [3, 3.5, 4, 3.9, 3.8, 3.9];

export function facade() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .85 });
  mat.onBeforeCompile = s => {
    s.uniforms.uNight = shared.uNight; Object.assign(s.uniforms, shade);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 cell; attribute vec4 look; varying vec4 vCell; varying vec3 vLook; varying float vFlat; varying vec3 vAt; varying vec3 vN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCell = cell; vLook = look.xyz; vFlat = look.w; vAt = position; vN = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec4 vCell; varying vec3 vLook; varying float vFlat; varying vec3 vAt; varying vec3 vN; uniform float uNight; ${NOISE} ${SURFACE} ${MIRROR}
      vec4 stuffed; float glass, lampy; vec3 inside;
      float span(float x, float a, float b, float w){ return smoothstep(a - w, a + w, x) - smoothstep(b - w, b + w, x); }
      // What is behind a window: a plain room as deep as it is wide, seen by looking along the ray to its nearest wall.
      vec3 room(vec2 f, vec2 size, vec3 ray, float seed){
        vec3 p = vec3(f * size, 0.), box = vec3(size, 5.), t = (step(0., ray) * box - p) / (ray + sign(ray) * 1e-4 + 1e-5);
        float d = min(t.x, min(t.y, t.z)); vec3 a = p + ray * d;
        vec3 c = mix(vec3(.62, .57, .49), vec3(.42, .5, .55), h21(vec2(seed, 3.1)));
        if (d == t.y) c = ray.y > 0. ? vec3(.8) + step(.7, fract(a.z * .5)) * step(abs(a.x / size.x - .5), .3) * 1.6 : vec3(.25, .2, .16);
        else if (d == t.z) c *= .6 + .6 * step(.5, h21(floor(a.xy * vec2(1.3, 1.1)) + seed));
        if (vLook.x > 5.5 && d == t.z) { vec2 g = a.xy * vec2(3.4, 2.4), s = fract(g); c = mix(vec3(.3, .22, .15), .3 + .7 * vec3(h21(floor(g) + seed), h21(floor(g) + seed + 7.), h21(floor(g) + seed + 13.)), step(.12, s.x) * step(.14, s.y) * step(.3, h21(floor(g) + 3.)) * step(a.y, 2.3)); }
        return c * (1.1 - a.z * .13);
      }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        glass = 0.; lampy = 0.; stuffed = vec4(1., 0., 0., .85); inside = vec3(0.);
        float st = floor(vLook.x + .5), seed = vLook.y, wear = vn(vAt.xz * .23 + vAt.y * .11) * .5 + vn(vec2(vAt.x + vAt.z, vAt.y * .4) * 1.7) * .5;
        if (st < -.5) { diffuseColor.rgb *= .78 + .3 * vn(vAt.xz * .4) + .12 * h21(floor(vAt.xz * 1.4)); if (vN.y > .5) { stuffed = stuff(vAt.xz / 2.4, 2.); diffuseColor.rgb *= mix(1., stuffed.r, .6); } } // roofs
        else {
          vec2 size = vCell.zw, c = vCell.xy, f = fract(c), id = floor(c), w = fwidth(c) * .75 + .002;
          float u = c.x * size.x, y = c.y * size.y, base = step(c.y, 1.) * step(vLook.z, .5), px = length(fwidth(vec2(u, y))), near = 1. - smoothstep(.01, .06, px);
          if (st < .5) diffuseColor.rgb *= 1. - .24 * near * smoothstep(.75, .98, fract(y * 7.)); // clapboard
          else if (st < 1.5) { stuffed = stuff(vec2(u, y) / vec2(1.704, 1.625), 0.); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.44, .41, .37), smoothstep(1.3, 1.5, stuffed.r) * .3) * stuffed.r; }
          else if (st < 2.5) diffuseColor.rgb *= 1. - .16 * near * step(.965, max(fract(u / 1.2), fract(y / .8)));
          else if (st > 3.5 && st < 4.5) diffuseColor.rgb *= 1. - .1 * near * step(.98, max(fract(u / 2.4), fract(y / 1.9)));
          if (st > 1.5) { stuffed = stuff(vec2(u, y) / 3., 1.); if (st > 2.5 && (st < 3.5 || st > 4.5)) stuffed = mix(vec4(1., 0., 0., .5), stuffed, .15); diffuseColor.rgb *= stuffed.r; }
          // Rain has drawn soot down the walls.
          diffuseColor.rgb *= (.84 + wear * .28) * (1. - .16 * smoothstep(.55, .9, vn(vec2(u * 2.3 + seed, y * .16))) * step(st, 4.5));
          vec4 o = st < .5 ? vec4(.32, .68, .26, .78) : st < 1.5 ? vec4(.26, .74, .24, .8) : st < 2.5 ? vec4(.2, .8, .16, .84) : st < 3.5 ? vec4(.03, .97, .04, .8) : st < 4.5 ? vec4(.1, .9, .3, .84) : vec4(.05, .95, .24, .92);
          float shop = base * step(.5, st) * step(.35, h21(vec2(seed, 7.))) * step(fract(seed), .25); if (shop > .5) o = vec4(.06, .94, .13, .82);
          if (st > 5.5) { shop = 1.; o = vec4(.035, .965, .02, .98); } // a shop's own front
          float has = step(.1, size.x) * (1. - step(.5, base) * step(st, .5) * step(.86, h21(id + seed))) * step(vLook.z, 1.5) * step(-.001, c.y);
          vec3 t = normalize(cross(vec3(0, 1, 0), vN)), v = normalize(vAt - cameraPosition), ray = vec3(-dot(v, t), v.y, -dot(v, vN));
          // The pane stands back in the wall: follow the ray in to it, and where that meets the side of the opening first, show the side.
          float deep = (1. - vFlat) * (st < .5 ? .09 : st > 2.5 && st < 3.5 || st > 4.5 ? .07 : .17) * (1. - smoothstep(.04, .2, px)); vec2 q = f + ray.xy / max(ray.z, .12) * deep / max(size, .1);
          float hole = span(f.x, o.x, o.y, w.x) * span(f.y, o.z, o.w, w.y) * has; glass = hole; vec3 sun = vec3(0., 0., -1.);
          #if NUM_DIR_LIGHTS > 0
            sun = inverseTransformDirection(directionalLights[0].direction, viewMatrix); sun = vec3(-dot(sun, t), sun.y, dot(sun, vN));
          #endif
          float dusk = 0.;
          if (deep > .001) {
            glass *= span(q.x, o.x, o.y, w.x) * span(q.y, o.z, o.w, w.y);
            if (sun.z > .03) { // the opening shades the pane, and the sill and the head the wall below them
              vec2 k = sun.xy / sun.z, s = q + k * deep / max(size, .1); dusk = 1. - span(s.x, o.x, o.y, w.x + .01) * span(s.y, o.z, o.w, w.y + .01);
              float drop = min(k.y * .1, .5) / size.y, over = span(f.x + k.x * .06 / size.x, o.x - .12 / size.x, o.y + .12 / size.x, w.x + .01) * has, sill = o.z - .09 / size.y;
              diffuseColor.rgb *= 1. - .42 * deep / (deep + .03) * over * (1. - hole) * span(f.y, sill - drop, sill, w.y + .004);
            }
          }
          float edge = span(f.x, o.x - .07 / max(size.x, .1), o.y + .07 / max(size.x, .1), w.x) * span(f.y, o.z - .09 / size.y, o.w + .07 / size.y, w.y) * has;
          vec3 side = (st < .5 ? vec3(.62, .6, .55) : diffuseColor.rgb) * (q.y > o.w ? .3 : q.y < o.z ? .95 : sun.z > .03 && (q.x < o.x) == (sun.x > 0.) ? .85 : .5);
          bool stone = vFlat < .5 && st > .5 && st < 1.5; // brick has a stone sill and lintel, and its white frame stands back with the glass
          if (stone) edge = max(hole, span(f.x, o.x - .1 / max(size.x, .1), o.y + .1 / max(size.x, .1), w.x) * max(span(f.y, o.z - .11 / size.y, o.z, w.y), span(f.y, o.w, o.w + .2 / size.y, w.y)) * has);
          diffuseColor.rgb = mix(diffuseColor.rgb, stone ? vec3(.4, .37, .32) * (.85 + .3 * wear) : st < 1.5 ? vec3(.62, .6, .55) : diffuseColor.rgb * .55, (edge - hole) * .8);
          diffuseColor.rgb = mix(diffuseColor.rgb, side, hole - glass); if (deep > .001) f = mix(f, clamp(q, o.xz, o.yw), hole);
          // Bars between the panes.
          float mid = st > 5.5 ? 0. : st < 2.5 ? max(1. - smoothstep(.0, .03 + w.y, abs(f.y - (o.z + o.w) * .5)), 0.) : 1. - smoothstep(.0, .015 + w.x, abs(f.x - .5));
          if (vFlat < .5 && st < 2.5 && shop < .5) { // a sash: a frame round the panes and a bar where they meet
            vec2 rim = .055 / max(size, .1); mid = 1. - span(f.x, o.x + rim.x, o.y - rim.x, w.x) * span(f.y, o.z + rim.y, o.w - rim.y, w.y) * (1. - span(f.y, (o.z + o.w - rim.y) * .5, (o.z + o.w + rim.y) * .5, w.y));
          }
          float bar = glass * mid * .85 * (1. - smoothstep(.05, .3, px)); diffuseColor.rgb = mix(diffuseColor.rgb, (st < 1.5 ? vec3(.5, .48, .44) : vec3(.16, .17, .18)) * (1. - .45 * dusk), bar); glass -= bar;
          float r = h21(id + seed), on = step(1. - (.12 + uNight * .38 + shop * .5), r);
          vec3 rm = mix(vec3(.3), room(f, max(size, .5), ray, r * 91.), 1. - smoothstep(.08, .4, px));
          // The top and one side of the opening throw a shadow on the pane.
          float shade = smoothstep(0., .1, o.w - f.y) * .5 + .5;
          float blind = step(.6, h21(id * 1.7 + seed)) * step(o.w - (o.w - o.z) * .45 * h21(id * 2.3 + seed), f.y) * (1. - shop);
          inside = mix(rm * (.055 + .1 * on + .1 * step(5.5, st) * on), vec3(.4, .38, .34) * .5, blind) * shade;
          lampy = on * glass * (.05 + uNight) * (1. - blind * .6);
          vec3 tint = st > 2.5 && st < 3.5 ? vec3(.05, .085, .1) : vec3(.03, .035, .04);
          inside += tint * .5; inside *= 1. - .5 * dusk;
          diffuseColor.rgb = mix(diffuseColor.rgb, inside, glass);
          inside = rm * mix(vec3(1., .74, .42), vec3(.92, .95, 1.), step(.55, h21(vec2(seed, id.y))));
          diffuseColor.rgb *= 1. - .3 * (1. - smoothstep(0., 1.2, y)) * step(vLook.z, .5) * (1. - glass);
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(clamp(stuffed.w, .3, 1.), .06, glass);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(vLook.x > 4.5 ? .25 : 0., vLook.x > 2.5 && vLook.x < 3.5 ? .3 : .08, glass);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += inside * lampy * .85;')
      // Panes are never quite flat, so each mirrors the sky a little differently.
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + (viewMatrix * vec4(normalize(cross(vN, abs(vN.y) > .5 ? vec3(0., 0., 1.) : vec3(0., 1., 0.)) * vec3(-1.)) * -stuffed.y + (abs(vN.y) > .5 ? vec3(0., 0., 1.) : vec3(0., 1., 0.)) * stuffed.z, 0.)).xyz * .6 * (1. - glass));\nif (glass > .01) normal = normalize(normal + glass * .035 * (vec3(h21(floor(vCell.xy) + 1.), h21(floor(vCell.xy) + 2.), h21(floor(vCell.xy) + 3.)) - .5));')
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        vec3 shut = shutIn(vAt.xz + vN.xz * 5.); float open = 1. - smoothstep(.1, .8, shut.r) * .4 * exp(-vAt.y / 16.); open *= 1. - .3 * (1. - smoothstep(0., 2.2, vAt.y)) * step(abs(vN.y), .5);
        reflectedLight.indirectDiffuse *= open; reflectedLight.indirectSpecular *= mix(open, 1., glass);
        if (glass > .01 && uMirror.x > .01) {
          vec3 out_ = normalize(vAt - cameraPosition), wob = inverseTransformDirection(normal, viewMatrix), r = reflect(out_, wob); float F = .07 + .06 * step(2.5, vLook.x) + .87 * pow(1. - clamp(-dot(out_, wob), 0., 1.), 5.);
          reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, street(vAt, r) * F, glass * uMirror.x);
        }`);
  };
  return mat;
}

export function buildings(map) {
  const trim = new Trim(map), out = new THREE.Group(), tiles = new Map(), mat = out.userData.mat = facade(), size = 260, col = new THREE.Color(), top = new THREE.Color();
  for (const b of map.buildings) {
    if (b.x) continue;
    const [x, z] = b.r[0][0], key = `${Math.floor(x / size)},${Math.floor(z / size)}`;
    if (!tiles.has(key)) tiles.set(key, new Heap(['cell', 4], ['look', 4]));
    const heap = tiles.get(key), rand = rng(b.d + 1), pal = WALLS[b.s];
    { let a = 0; const r = b.r[0]; r.forEach(([p, q], i) => { const [u, v] = r[(i + 1) % r.length]; a += p * v - u * q; }); b.k = b.d % 97 + (Math.abs(a) < 840 && b.h < 17 ? .5 : 0); } // a half says: a house, with no shop windows
    col.set(b.c ?? pal[Math.floor(rand() * pal.length)]); if (b.c !== undefined) { const h = col.getHSL({}); col.setHSL(h.h, h.s * .7, Math.min(.72, h.l)); } else col.offsetHSL(0, 0, (rand() - .5) * .06);
    top.set(b.t ?? [0x6d6b67, 0x8b8a86, 0xb1b0ab, 0x55534f][Math.floor(rand() * 4)]);
    // How far the cornice stands out: old flat roofs have one, big and new buildings a plain edge.
    const old = b.s < 2 && b.h > 6 && b.h < 17 && b.d % 5 < 3; b.y ??= b.l > .5 ? 0 : old ? (b.s ? .36 : .42) : b.s === 0 ? .22 : b.s === 2 && b.h < 30 ? .36 : .08;
    const low = b.e && new THREE.Color(b.e[1]); if (low) { const h = low.getHSL({}); low.setHSL(h.h, h.s * .7, Math.min(.72, h.l)); }
    if (b.f) { modelled(heap, b, col, top, low, trim); continue; }
    const dome = b.o ? b.o[0] : 0, high = Math.max(b.l + .4, b.h - dome), lift = b.l > .5 ? 1 : 0;
    const floors = b.j ?? Math.max(1, Math.round((high - b.l) / FLOOR[b.s])), fh = (high - b.l) / floors;
    for (const r of b.r) for (let i = 0; i < r.length; i++) {
      const [ax, az] = r[i], [bx, bz] = r[(i + 1) % r.length], d = Math.hypot(bx - ax, bz - az); if (d < .05) continue;
      const nx = (bz - az) / d, nz = -(bx - ax) / d, n = d < 1.3 ? 0 : Math.max(1, Math.round(d / (b.w ?? BAY[b.s]))), bw = n ? d / n : 0;
      for (const [f0, f1, c, s] of low && floors > 1 ? [[0, 1, low, b.e[0]], [1, floors, col, b.s]] : [[0, floors, col, b.s]]) {
        const y0 = b.l + f0 * fh, y1 = b.l + f1 * fh, look = [s, b.k, lift, 0];
        heap.quad(heap.v(bx, y0, bz, nx, 0, nz, c, [n, f0, bw, fh], look), heap.v(ax, y0, az, nx, 0, nz, c, [0, f0, bw, fh], look), heap.v(ax, y1, az, nx, 0, nz, c, [0, f1, bw, fh], look), heap.v(bx, y1, bz, nx, 0, nz, c, [n, f1, bw, fh], look));
      }
      { if (!b.g && b.y) trim.edge(heap, b, [ax, az], [bx, bz], high, b.y); if (low && floors > 1) trim.ledge(heap, b, [ax, az], [bx, bz], b.l + fh); }
    }
    const plain = [0, 0, 0, 1], roof = [-1, 0, 0, 1];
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

/** A building from the city's survey: real faces, on which bays and floors are laid out. */
function modelled(heap, b, col, top, low, trim) {
  const floors = b.j ?? Math.max(1, Math.round(b.h / FLOOR[b.s])), fh = b.h / floors, plant = new THREE.Color(0x9a9c9c), dark = top.clone().multiplyScalar(.8), lift = b.l > .5 ? 1 : 0;
  const put = (ring, holes, n, c, cell, look) => { // flat on its own plane
    const tall = Math.abs(n.y) < .5, u = new THREE.Vector3(-n.z, 0, n.x).normalize(), on = p => tall ? new THREE.Vector2(p[0] * u.x + p[2] * u.z, p[1]) : new THREE.Vector2(p[0], p[2]);
    const all = [ring, ...holes].flat(), at = heap.count; let tri; try { tri = THREE.ShapeUtils.triangulateShape(ring.map(on), holes.map(h => h.map(on))); } catch { return; }
    for (const p of all) heap.v(...p, n.x, n.y, n.z, c, cell(p), [...look, 0]);
    const A = new THREE.Vector3(), B = new THREE.Vector3(), D = new THREE.Vector3();
    for (const [i, j, k] of tri) { A.set(...all[i]); B.set(...all[j]).sub(A); D.set(...all[k]).sub(A); B.cross(D).dot(n) > 0 ? heap.i.push(at + i, at + j, at + k) : heap.i.push(at + i, at + k, at + j); }
  };
  const cut = (ring, y, up) => { const out = []; ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length], a = up ? p[1] >= y : p[1] <= y, c = up ? q[1] >= y : q[1] <= y; if (a) out.push(p); if (a !== c) { const k = (y - p[1]) / (q[1] - p[1]); out.push([p[0] + (q[0] - p[0]) * k, y, p[2] + (q[2] - p[2]) * k]); } }); return out; };
  for (const [isWall, ring, ...holes] of b.f) {
    const n = new THREE.Vector3(); ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length]; n.x += (p[1] - q[1]) * (p[2] + q[2]); n.y += (p[2] - q[2]) * (p[0] + q[0]); n.z += (p[0] - q[0]) * (p[1] + q[1]); }); if (n.lengthSq() < 1e-6) continue; n.normalize();
    if (!isWall) { put(ring, holes, n, n.y < 0 ? col : ring[0][1] > b.h + 1 ? dark : top, () => [0, 0, 0, 1], [-1, 0, 0]); continue; }
    const ux = -n.z, uz = n.x, us = ring.map(p => p[0] * ux + p[2] * uz), u0 = Math.min(...us), wide = Math.max(...us) - u0, y0 = Math.min(...ring.map(p => p[1])), y1 = Math.max(...ring.map(p => p[1])); if (wide < .02 || y1 - y0 < .02) continue;
    if (b.y) ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length], y = p[1]; if (Math.abs(y - q[1]) < .15 && y > y1 - 1.2 && y > (y0 + y1) / 2 && y > b.h - 1.5 && y < b.h + 2.5) { const fwd = (q[0] - p[0]) * n.z - (q[2] - p[2]) * n.x < 0; trim.edge(heap, b, fwd ? [p[0], p[2]] : [q[0], q[2]], fwd ? [q[0], q[2]] : [p[0], p[2]], y, b.y); } });
    const bays = Math.max(1, Math.round(wide / (b.w ?? BAY[b.s]))), bw = wide / bays, cell = p => [(p[0] * ux + p[2] * uz - u0) / bw, p[1] / fh, bw, fh];
    // Machine rooms, parapets and slivers have no windows; nor do floors that the roof below or above would cut through.
    const machine = y0 > b.h - 2 && y1 - y0 < 7, lo = Math.ceil((y0 - .3) / fh) * fh, hi = Math.floor((y1 + .4) / fh) * fh, blank = [b.s === 3 || b.s === 5 ? 5 : b.s, b.k, 2];
    if (!machine && wide > 1.3 && !holes.length && hi - lo < fh * .9 && y1 - y0 > 3) { // too short for the building's own floors: it gets some that fit
      const k = Math.max(1, Math.round((y1 - y0) / fh)), own = (y1 - y0) / k, from = y0 < 1 ? 0 : 1; put(ring, [], n, col, p => [(p[0] * ux + p[2] * uz - u0) / bw, (p[1] - y0) / own + from, bw, own], [b.s, b.k, lift]); continue;
    }
    if (low && !machine && !holes.length && wide < 1.3 && y0 < .1 && y1 > fh * 1.5) { put(cut(ring, fh, true), [], n, col, cell, blank); put(cut(ring, fh, false), [], n, low, cell, [b.e[0], b.k, 2]); trim.ledge(heap, b, [n.x, n.z], [u0, wide], fh, ring); continue; }
    if (machine || wide < 1.3 || hi - lo < fh * .9 || holes.length) { put(ring, holes, n, machine ? plant : col, cell, machine ? [5, b.k, 2] : blank); continue; }
    if (b.s === 3 || b.s === 5) { put(ring, [], n, col, cell, [b.s, b.k, lift]); continue; } // a glass skin runs on through
    const rest = [[cut(ring, lo, false), y0 < lo - .02], [cut(ring, hi, true), y1 > hi + .02]]; for (const [r, on] of rest) if (on && r.length > 2) put(r, [], n, col, cell, blank);
    const mid = cut(cut(ring, lo, true), hi, false), own = low && lo < .1 && hi > fh * 1.5; if (mid.length > 2) put(own ? cut(mid, fh, true) : mid, [], n, col, cell, [b.s, b.k, lift]);
    if (own && mid.length > 2) { put(cut(mid, fh, false), [], n, low, cell, [b.e[0], b.k, lift]); trim.ledge(heap, b, [n.x, n.z], [u0, wide], fh, ring); }
  }
}

/** Cornices at the roof and ledges above the shops, on walls that stand free. Walls run from a to b with the street at (bz - az, ax - bx). */
class Trim {
  constructor(map) { this.map = map; this.grid = new Map(); for (const b of map.buildings) { const xs = b.r[0].map(p => p[0]), zs = b.r[0].map(p => p[1]); for (let i = Math.floor(Math.min(...xs) / 30); i <= Math.floor(Math.max(...xs) / 30); i++) for (let j = Math.floor(Math.min(...zs) / 30); j <= Math.floor(Math.max(...zs) / 30); j++) { const k = i + ',' + j; if (!this.grid.has(k)) this.grid.set(k, []); this.grid.get(k).push(b); } } }
  over(x, z, y, not) { return (this.grid.get(Math.floor(x / 30) + ',' + Math.floor(z / 30)) || []).some(b => b !== not && b.h > y && (b.l || 0) < y && contains(b.r[0], x, z)); }
  edge(heap, b, a, e, y, out) {
    const d = Math.hypot(e[0] - a[0], e[1] - a[1]); if (d < .8) return; const u = [(e[0] - a[0]) / d, (e[1] - a[1]) / d], n = [u[1], -u[0]], at = (s, o) => [a[0] + u[0] * s + n[0] * o, a[1] + u[1] * s + n[1] * o];
    if ([.15, .5, .85].filter(k => this.over(...at(d * k, .5), y - .4, b)).length > 1) return;
    if (out > .1 && ![4, 8, 12, 16, 20].some(k => this.map.isRoad(...at(d / 2, k)))) out = .08; // the back is plain
    // It turns the corner where the building does, and stops against a neighbour.
    const past = (s, k) => !contains(b.r[0], ...at(s + k * .25, -.25)) && !this.over(...at(s + k * .4, -.4), y - .4, b) ? out : 0, s0 = -past(0, -1), s1 = d + past(d, 1), wood = b.s === 0, c = out < .1 ? new THREE.Color(0x8f8b83) : new THREE.Color(wood ? 0xa19e95 : [0xa9a294, 0x6b5a4c, 0x9c9588][b.d % 3]);
    if (out < .1) return this.bar(heap, a, u, n, s0, s1, y - .22, y + .06, out, c, 'ft');
    this.bar(heap, a, u, n, s0, s1, y - .16, y + .06, out, c); this.bar(heap, a, u, n, s0 && -.12, s1 > d ? d + .12 : d, y - .3, y - .16, out * .55, c, 'fbe'); this.bar(heap, a, u, n, s0 && -.05, s1 > d ? d + .05 : d, y - .56, y - .3, .05, c, 'f');
    if (out > .3) { const k = Math.max(2, Math.round(d / 1.1)); for (let i = 0; i < k; i++) { const s = (i + .5) * d / k; this.bar(heap, a, u, n, s - .055, s + .055, y - .5, y - .16, out * .7, c, 'fbe'); } }
  }
  ledge(heap, b, a, e, y, ring) {
    if (ring) { const [nx, nz] = a, ux = -nz, uz = nx, [u0, wide] = e, p = ring[0], o = p[0] * nx + p[2] * nz, to = s => [ux * s + nx * o, uz * s + nz * o]; a = to(u0); e = to(u0 + wide); }
    const d = Math.hypot(e[0] - a[0], e[1] - a[1]); if (d < .15) return; const u = [(e[0] - a[0]) / d, (e[1] - a[1]) / d], n = [u[1], -u[0]], m = [(a[0] + e[0]) / 2, (a[1] + e[1]) / 2];
    if (this.over(m[0] + n[0] * .5, m[1] + n[1] * .5, y, b) || this.map.photo?.(m[0], m[1], Math.atan2(n[1], n[0]), d) > .2) return;
    this.bar(heap, a, u, n, 0, d, y - .3, y + .02, .07, new THREE.Color(0x98948a), 'fe'); this.bar(heap, a, u, n, 0, d, y + .02, y + .1, .16, new THREE.Color(0xa19d92));
  }
  bar(heap, a, u, n, s0, s1, y0, y1, out, c, show = 'fbte') { // only the sides that show: front, bottom, top, ends
    const at = (s, o) => [a[0] + u[0] * s + n[0] * o, a[1] + u[1] * s + n[1] * o], A = at(s0, -.02), B = at(s1, -.02), C = at(s1, out), D = at(s0, out);
    const q = (N, ...p) => { const id = p.map(([v, y]) => heap.v(v[0], y, v[1], ...N, c, [0, 0, 0, 1], [-1, 0, 0, 1])), [k, l, m] = p.map(([v, y]) => [v[0], y, v[1]]), [ax, ay, az] = l.map((v, i) => v - k[i]), [bx, by, bz] = m.map((v, i) => v - k[i]); (ay * bz - az * by) * N[0] + (az * bx - ax * bz) * N[1] + (ax * by - ay * bx) * N[2] > 0 ? heap.quad(...id) : heap.quad(...id.reverse()); };
    if (show.includes('f')) q([n[0], 0, n[1]], [D, y0], [C, y0], [C, y1], [D, y1]); if (show.includes('b')) q([0, -1, 0], [A, y0], [B, y0], [C, y0], [D, y0]); if (show.includes('t')) q([0, 1, 0], [A, y1], [B, y1], [C, y1], [D, y1]); if (show.includes('e')) { q([-u[0], 0, -u[1]], [A, y0], [D, y0], [D, y1], [A, y1]); q([u[0], 0, u[1]], [B, y0], [C, y0], [C, y1], [B, y1]); }
  }
}

function centre(r) { let x = 0, z = 0; for (const p of r) { x += p[0]; z += p[1]; } return [x / r.length, z / r.length]; }
function contains(r, x, z) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > z) !== (r[j][1] > z) && x < (r[j][0] - r[i][0]) * (z - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; }

function round(heap, b, y, h, c) {
  const [cx, cz] = centre(b.r[0]), R = Math.min(...b.r[0].map(p => Math.hypot(p[0] - cx, p[1] - cz))), A = 32, E = 10, at = heap.count;
  for (let j = 0; j <= E; j++) for (let i = 0; i <= A; i++) {
    const a = i / A * Math.PI * 2, e = j / E * Math.PI / 2, x = Math.cos(a) * Math.cos(e), z = Math.sin(a) * Math.cos(e), s = Math.sin(e), n = Math.hypot(x, z, s * R / h);
    heap.v(cx + x * R, y + s * h, cz + z * R, x / n, s * R / h / n, z / n, c, [0, 0, 0, 1], [-1, 0, 0, 1]);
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
  face([at(p, o), at(q, o), at(e1, t), at(e0, t)], dark, [-1, 0, 0, 1]); face([at(r, o), at(s, o), at(e0, t), at(e1, t)], dark, [-1, 0, 0, 1]);
  face([at(p, y, 1), at(e0, t, 1), at(s, y, 1)], wallc, [0, 3, 1, 1]); face([at(q, y, 1), at(e1, t, 1), at(r, y, 1)], wallc, [0, 3, 1, 1]);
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
    ring.forEach((v, k) => { const n = ring[(k + 1) % 4], l = Math.hypot(n[0] - v[0], n[1] - v[1]), nx = (n[1] - v[1]) / l, nz = -(n[0] - v[0]) / l, look = [-1, 0, 0, 1], f = [0, 0, 0, 1];
      heap.quad(heap.v(...[n[0], y, n[1]], nx, 0, nz, c, f, look), heap.v(v[0], y, v[1], nx, 0, nz, c, f, look), heap.v(v[0], y + h, v[1], nx, 0, nz, c, f, look), heap.v(n[0], y + h, n[1], nx, 0, nz, c, f, look)); });
    const k = ring.map(v => heap.v(v[0], y + h, v[1], 0, 1, 0, c, [0, 0, 0, 1], [-1, 0, 0, 1])); heap.quad(k[3], k[2], k[1], k[0]);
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
  const m = heap.mesh(mat); m.receiveShadow = true; m.renderOrder = 1; return squares(m);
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
