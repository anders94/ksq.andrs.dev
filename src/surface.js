// What things are made of: brick, stone and asphalt as small repeating pictures, made here and not photographed;
// how much sky each spot on the ground sees; and what the windows mirror.
import * as THREE from 'three';

const N = 512, LAYERS = 4;
export const shade = { uSurface: { value: null }, uOpen: { value: null }, uOpenBox: { value: new THREE.Vector4() }, uMirrorA: { value: null }, uMirrorB: { value: null }, uMirrorAt: { value: [new THREE.Vector3(), new THREE.Vector3()] }, uMirror: { value: new THREE.Vector2(0, 0) } };

/** Smooth noise that repeats after n steps. */
function lattice(n, seed) {
  const v = new Float32Array(n * n); let s = seed * 7919 + 17; for (let i = 0; i < v.length; i++) v[i] = (s = s * 16807 % 2147483647) / 2147483647;
  return (x, y) => { // x, y in 0..1
    x *= n; y *= n; const i = Math.floor(x), j = Math.floor(y); let f = x - i, g = y - j; f *= f * (3 - 2 * f); g *= g * (3 - 2 * g);
    const a = i % n, b = (i + 1) % n, c = j % n * n, d = (j + 1) % n * n; return (v[a + c] * (1 - f) + v[b + c] * f) * (1 - g) + (v[a + d] * (1 - f) + v[b + d] * f) * g;
  };
}
/** Each layer: red, how bright; green and blue, the lean of the surface; alpha, how rough. */
function pictures() {
  const data = new Uint8Array(N * N * 4 * LAYERS), h = new Float32Array(N * N), tone = new Float32Array(N * N), rough = new Float32Array(N * N);
  const L = [4, 9, 23, 61, 128, 256].map((n, i) => lattice(n, i + 3)), step = (a, b, x) => { x = Math.max(0, Math.min(1, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
  const make = [
    // 0: brick, 8 across and 24 up, 1.7 m by 1.63 m, the mortar set back.
    (u, v) => {
      const row = Math.floor(v * 24), x = u * 8 + (row % 2) * .5, col = Math.floor(x) % 8, fx = x - Math.floor(x), fy = v * 24 - row, k = L[4]((col * 17 + 3) % 128 / 128, (row * 5 + 1) % 128 / 128), wob = (L[3](u, v) - .5) * .1;
      const e = Math.min(step(0, .045, Math.min(fx, 1 - fx) - .015 + wob * .3), step(0, .13, Math.min(fy, 1 - fy) - .06 + wob)), g = L[5](u, v) * .5 + L[4](u, v) * .5;
      return [e * (.8 + k * .2) + g * .16, e * (.62 + k * .52 + (g - .5) * .28) + (1 - e) * (.98 + (g - .5) * .3), .84 + g * .12];
    },
    // 1: cast concrete and cut stone, 3 m: pores, faint clouds.
    (u, v) => { const g = L[5](u, v), c = L[1](u, v) * .5 + L[2](u, v) * .5, pore = step(.84, .93, L[4](u, v)); return [.6 + g * .1 - pore * .55 + c * .1, .88 + c * .2 + (g - .5) * .1 - pore * .2, .8 + g * .12]; },
    // 2: asphalt, 2 m: stones in tar, some worn bright.
    (u, v) => { const a = L[4](u, v), b = L[5](u, v), s = step(.45, .75, a * .55 + b * .5), w = L[1](u, v); return [s * .8 + b * .25, .78 + s * (.2 + b * .3) + (w - .5) * .16, .95 - s * .2 - w * .06]; },
    // 3: broomed concrete for walking on, 1.5 m, with a tooled joint at its edge.
    (u, v) => { const d = Math.min(u, 1 - u, v, 1 - v), j = step(.004, .013, d), g = L[5](u, v), broom = L[5](u * .06 % 1, v), c = L[1](u, v) * .6 + L[2](u, v) * .4; return [j * .9 + broom * .1 + g * .08, (.55 + j * .4) * (.92 + c * .16) + (g - .5) * .12, .86 + g * .1]; }];
  const deep = [2.4, 1.3, 1.5, 1.6];
  for (let l = 0; l < LAYERS; l++) {
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const o = j * N + i; [h[o], tone[o], rough[o]] = make[l]((i + .5) / N, (j + .5) / N); }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const o = j * N + i, q = (l * N * N + o) * 4, dx = h[j * N + (i + 1) % N] - h[j * N + (i + N - 1) % N], dy = h[(j + 1) % N * N + i] - h[(j + N - 1) % N * N + i];
      data[q] = Math.max(0, Math.min(255, tone[o] * 160)); data[q + 1] = Math.max(0, Math.min(255, 128 - dx * deep[l] * 60)); data[q + 2] = Math.max(0, Math.min(255, 128 - dy * deep[l] * 60)); data[q + 3] = rough[o] * 255;
    }
  }
  const t = new THREE.DataArrayTexture(data, N, N, LAYERS); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}

/** How shut in each spot is: by what stands around it (red), by a wall right beside it (green), by a bridge overhead (blue). */
function openness(map) {
  const [x0, z0, x1, z1] = map.box, F = 2, w = Math.ceil((x1 - x0) / F), h = Math.ceil((z1 - z0) / F), c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.globalCompositeOperation = 'lighten';
  const area = rs => { g.beginPath(); for (const r of rs) { r.forEach(([x, z], i) => g[i ? 'lineTo' : 'moveTo']((x - x0) / F, (z - z0) / F)); g.closePath(); } g.fill('evenodd'); };
  for (const b of map.buildings) if (b.l < 2.2) { const v = Math.round(255 * Math.min(1, b.h / 26)); g.fillStyle = `rgb(${v},255,0)`; area(b.r); }
  for (const t of map.strips) if (t.flat) { g.fillStyle = '#00f'; for (const p of t.whole) { const [x, z] = p[0][0]; if (map.stripY(t, x, z) > 0) area(p); } }
  const px = g.getImageData(0, 0, w, h).data, a = new Float32Array(w * h), b = new Float32Array(w * h), out = new Uint8Array(w * h * 4);
  const blur = (ch, r) => {
    for (let i = 0; i < a.length; i++) a[i] = px[i * 4 + ch];
    let p = a, q = b;
    for (let k = 0; k < 2; k++) for (const [n, m, sn, sm] of [[h, w, w, 1], [w, h, 1, w]]) {
      for (let j = 0; j < n; j++) { let s = 0; const o = j * sn; for (let i = -r; i <= r; i++) s += p[o + Math.max(0, Math.min(m - 1, i)) * sm]; for (let i = 0; i < m; i++) { q[o + i * sm] = s / (2 * r + 1); s += p[o + Math.min(m - 1, i + r + 1) * sm] - p[o + Math.max(0, i - r) * sm]; } }
      [p, q] = [q, p];
    }
    for (let i = 0; i < a.length; i++) out[i * 4 + ch] = p[i];
  };
  blur(0, 6); blur(1, 1); blur(2, 1);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const o = (j * w + i) * 4 + 2; if (out[o]) { const x = x0 + (i + .5) * F, z = z0 + (j + .5) * F, t = map.strip(x, z); if (!t?.flat || map.stripY(t, x, z) < 4.5) out[o] = 0; } out[o + 1] = 255; }
  const t = new THREE.DataTexture(out, w, h); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; shade.uOpenBox.value.set(x0, z0, 1 / (w * F), 1 / (h * F)); return t;
}

export function surfaces(map) { shade.uSurface.value = pictures(); shade.uOpen.value = openness(map); }

export const SURFACE = `
  precision highp sampler2DArray;
  uniform sampler2DArray uSurface; uniform sampler2D uOpen; uniform vec4 uOpenBox;
  // Two sizes of the same picture, so that it does not seem to repeat.
  vec4 stuff(vec2 uv, float layer){ vec4 t = texture(uSurface, vec3(uv, layer)); return vec4(t.r * 1.6, (t.gb - .5) * 2., t.a); }
  vec3 shutIn(vec2 p){ return texture2D(uOpen, (p - uOpenBox.xy) * uOpenBox.zw).rgb; }`;
export const MIRROR = `
  uniform samplerCube uMirrorA, uMirrorB; uniform vec3 uMirrorAt[2]; uniform vec2 uMirror;
  // The street as seen from near the rider, laid on a ball around that spot so that it stays put as one moves.
  vec3 toBall(vec3 p, vec3 r, vec3 c){ vec3 o = p - c; float R = max(45., length(o) + 6.), b = dot(o, r); return o + r * (sqrt(max(0., b * b - dot(o, o) + R * R)) - b); }
  vec3 street(vec3 p, vec3 r){ return mix(textureLod(uMirrorA, toBall(p, r, uMirrorAt[0]), .6).rgb, textureLod(uMirrorB, toBall(p, r, uMirrorAt[1]), .6).rgb, uMirror.y); }`;

/** Takes a picture of the street all round, one side a frame, whenever the rider has moved on. */
export class Mirror {
  constructor(renderer, scene, size) {
    this.renderer = renderer; this.scene = scene; const o = { type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.LinearMipmapLinearFilter };
    this.pair = [0, 1].map(() => new THREE.WebGLCubeRenderTarget(size, o)); this.blank = new THREE.CubeTexture(Array.from({ length: 6 }, () => { const c = document.createElement('canvas'); c.width = c.height = 1; return c; })); this.blank.needsUpdate = true; shade.uMirrorA.value = shade.uMirrorB.value = this.blank;
    this.cam = new THREE.CubeCamera(.5, 700, this.pair[0]); this.cam.coordinateSystem = renderer.coordinateSystem; this.cam.updateCoordinateSystem(); this.side = 6; this.front = 0; this.at = new THREE.Vector3(1e9, 0, 0); this.ever = false;
  }
  again() { this.at.x = 1e9; }
  update(p, y, dt, hide, on) {
    const u = shade.uMirror.value; u.x += ((on && this.ever ? 1 : 0) - u.x) * Math.min(1, dt * 3); u.y += Math.sign(this.front - u.y) * Math.min(Math.abs(this.front - u.y), dt * 2.5);
    if (!on) return;
    if (this.side > 5) { if (Math.abs(u.y - this.front) > .001 || Math.hypot(p.x - this.at.x, p.z - this.at.z) < 14) return; this.side = 0; this.at.set(p.x, y + 5, p.z); this.cam.position.copy(this.at); this.cam.updateMatrixWorld(true); }
    const back = 1 - this.front, t = this.pair[back], r = this.renderer, was = hide.map(o => o.visible), auto = r.shadowMap.autoUpdate; hide.forEach(o => o.visible = false); r.shadowMap.autoUpdate = false;
    // No window may look into the picture being made: until it is done they all have the other one.
    const slots = [shade.uMirrorA, shade.uMirrorB], sure = this.ever ? this.pair[this.front].texture : this.blank; slots.forEach(q => q.value = sure);
    t.texture.generateMipmaps = this.side === 5; r.setRenderTarget(t, this.side); r.render(this.scene, this.cam.children[this.side]); r.setRenderTarget(null);
    slots[this.front].value = sure; slots[back].value = this.side === 5 ? t.texture : sure;
    hide.forEach((o, i) => o.visible = was[i]); r.shadowMap.autoUpdate = auto;
    if (++this.side > 5) { shade.uMirrorAt.value[back].copy(this.at); this.front = back; if (!this.ever) { this.ever = true; u.y = back; } }
  }
}

/** A soft dark patch, for under cars. */
export function blob(l, w) {
  const g = new THREE.PlaneGeometry(l, w).rotateX(-Math.PI / 2).translate(0, .02, 0), m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12,
    vertexShader: 'varying vec2 p; varying float far; void main(){ p = uv * 2. - 1.; vec4 v = modelViewMatrix * instanceMatrix * vec4(position, 1.); far = -v.z; gl_Position = projectionMatrix * v; }',
    fragmentShader: 'varying vec2 p; varying float far; void main(){ vec2 q = max(abs(p) - vec2(.62, .4), 0.) / vec2(.38, .6); gl_FragColor = vec4(0., 0., 0., .62 * (1. - smoothstep(0., 1., length(q))) * (1. - smoothstep(1100., 1700., far))); }' });
  return [g, m];
}
