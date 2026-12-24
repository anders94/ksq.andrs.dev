// Real street photos on the walls: flattened by tools/photos_bake.py, from Mapillary (CC BY-SA).
import * as THREE from 'three';
import { NOISE } from './city.js';
import { shared } from './sky.js';
import { shade, SURFACE, MIRROR } from './surface.js';

const BASE = import.meta.env.BASE_URL, NEAR = 160, GONE = 260; // metres at which a sharp sheet comes and goes
const picture = async (url, shrink = 1) => {
  const r = await fetch(url); if (!r.ok || !r.headers.get('content-type')?.startsWith('image/')) throw Error(`${url}: ${r.status}`);
  const b = await r.blob(), how = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }; let i = await createImageBitmap(b, how);
  if (shrink > 1) { const s = await createImageBitmap(i, { ...how, resizeWidth: i.width / shrink, resizeHeight: i.height / shrink, resizeQuality: 'high' }); i.close(); i = s; }
  const t = new THREE.Texture(i); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true; return t;
};
/** The list of pieces and the small picture of them all. Without them the walls stay as drawn. */
export async function loadPhotos() {
  try {
    const r = await fetch(`${BASE}data/photos.json`); if (!r.ok || !r.headers.get('content-type')?.includes('json')) return null;
    const [list, small] = await Promise.all([r.json(), picture(`${BASE}photos/small.webp`)]); return { ...list, texture: small };
  } catch (e) { console.info('no street photos:', e.message); return null; }
}

export class Photos {
  constructor(data, map, scene, renderer, touch) {
    this.data = data; this.sheets = []; if (!data) return; this.renderer = renderer; this.touch = touch; this.most = touch ? 4 : 8; this.busy = 0; this.ready = []; data.texture.anisotropy = 4;
    const low = new Map(), S = 24, square = (x, z) => Math.floor(x / S) * 1009 + Math.floor(z / S); // the pieces at street level, by square
    for (const p of data.pieces) if (p[5] < .5) for (let i = Math.floor((Math.min(p[1], p[3]) - 1) / S); i <= Math.floor((Math.max(p[1], p[3]) + 1) / S); i++) for (let j = Math.floor((Math.min(p[2], p[4]) - 1) / S); j <= Math.floor((Math.max(p[2], p[4]) + 1) / S); j++) { const k = i * 1009 + j; low.has(k) ? low.get(k).push(p) : low.set(k, [p]); }
    /** How much of a stretch of wall w wide about x, z, facing dir, a photo covers at street level: 0 to 1. */
    map.photo = (x, z, dir, w) => {
      const nx = Math.cos(dir), nz = Math.sin(dir), n = Math.max(3, Math.ceil(w / .5)); let got = 0;
      for (let i = 0; i < n; i++) { const u = ((i + .5) / n - .5) * w, px = x - nz * u, pz = z + nx * u; if (low.get(square(px, pz))?.some(([, ax, az, bx, bz, , , , , , , gaps]) => { const l = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / l, uz = (bz - az) / l, s = ((px - ax) * ux + (pz - az) * uz) / l; if (s < 0 || s > 1 || Math.abs((px - ax) * -uz + (pz - az) * ux) > .8 || -uz * nx + ux * nz < .7) return false; for (let k = 0; k < gaps.length; k += 2) if (s > gaps[k] && s < gaps[k + 1]) return false; return true; })) got++; }
      return got / n;
    };
    for (const [k, c] of Object.entries(data.tones)) map.buildings[k].c = parseInt(c.slice(1), 16); // the floors above match
    this.joins(scene); data.sheets.forEach(([name, w, h, row], i) => {
      const P = [], N = [], U = [], I = [], K = [], mid = [0, 0]; const mine = data.pieces.filter(p => p[0] === i);
      for (const [, ax, az, bx, bz, y0, y1, x, y, pw, ph, , home, , marked] of mine) {
        const l = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / l, nz = (bx - ax) / l, at = P.length / 3, o = .03; mid[0] += (ax + bx) / 2 / mine.length; mid[1] += (az + bz) / 2 / mine.length;
        for (const [X, Z, Y, u, v] of [[ax, az, y0, x, y + ph], [bx, bz, y0, x + pw, y + ph], [bx, bz, y1, x + pw, y], [ax, az, y1, x, y]]) { P.push(X + nx * o, Y, Z + nz * o); N.push(nx, 0, nz); U.push(u / w, v / h); K.push(marked ? 1 + home * .618 % 1 : 0); // a building's lamps are alike
          }
        I.push(at, at + 1, at + 2, at, at + 2, at + 3);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setAttribute('marked', new THREE.Float32BufferAttribute(K, 1)); g.setIndex(I);
      const far = new THREE.Vector4(0, row / data.small[1], 1, h / 8 / data.small[1]), at = { value: far.clone() }, mesh = new THREE.Mesh(g, skin(data.texture, at)); mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; scene.add(mesh);
      this.sheets.push({ name, mesh, at, far, mid, sharp: null, state: 'far' });
    });
  }
  /** Pilasters and ledges where a photo stops part of the way along or up a wall. */
  joins(scene) {
    const list = this.data?.joins || []; if (!list.length) return; const m = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: .8 }), list.length), o = new THREE.Object3D(), c = new THREE.Color();
    list.forEach(([ax, az, bx, bz, y0, y1, nx, nz, hue], i) => { const l = Math.hypot(bx - ax, bz - az), post = l < .01; o.position.set((ax + bx) / 2 + nx * .06, (y0 + y1) / 2, (az + bz) / 2 + nz * .06); o.rotation.y = Math.atan2(nx, nz); o.scale.set(post ? .36 : l + .1, post ? y1 - y0 : .32, .26); o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, c.set(hue)); });
    m.castShadow = m.receiveShadow = true; m.computeBoundingSphere(); scene.add(m);
  }
  /** Fetches the sheets near by, gives one a frame to the graphics card, and lets go of those left behind. */
  update(p, close) {
    if (!this.data) return; const d = s => Math.hypot(s.mid[0] - p.x, s.mid[1] - p.z) - 60;
    const next = this.ready.shift(); if (next) { const [s, t] = next; if (d(s) > GONE) { t.image.close(); t.dispose(); s.state = 'far'; } else { t.anisotropy = this.touch ? 2 : 8; this.renderer.initTexture(t); s.sharp = t; s.mesh.material.map = t; s.at.value.set(0, 0, 1, 1); s.state = 'near'; } }
    if (this.wait-- > 0) return; this.wait = 12; const held = this.sheets.filter(s => s.sharp);
    for (const s of held) if (d(s) > GONE) this.drop(s);
    if (!close || this.busy > 1) return; const s = this.sheets.filter(s => s.state === 'far' && d(s) < NEAR).sort((a, b) => d(a) - d(b))[0]; if (!s) return;
    if (this.sheets.filter(s => s.state !== 'far' && s.state !== 'lost').length >= this.most) { const last = held.filter(s => s.sharp).sort((a, b) => d(b) - d(a))[0]; if (!last || d(last) < d(s) + 25) return; this.drop(last); }
    s.state = 'coming'; this.busy++; picture(`${BASE}photos/${s.name}.webp`, this.touch ? 2 : 1).then(t => this.ready.push([s, t]), () => { s.state = 'lost'; }).finally(() => this.busy--); // a lost one stays blurred
  }
  drop(s) { s.mesh.material.map = this.data.texture; s.at.value.copy(s.far); s.sharp.image.close(); s.sharp.dispose(); s.sharp = null; s.state = 'far'; }
  wait = 0;
  credit(link, list) {
    if (!this.data) return; link.hidden = false; const by = new Map(); for (const [id, who, year] of this.data.sources) { if (!by.has(who)) by.set(who, []); by.get(who).push([id, year]); }
    list.replaceChildren(...[...by].sort((a, b) => b[1].length - a[1].length).map(([who, all]) => { const li = document.createElement('li'); li.append(`${who}: `); all.forEach(([id, year], i) => { const a = document.createElement('a'); a.href = `https://www.mapillary.com/app/?pKey=${encodeURIComponent(id)}`; a.target = '_blank'; a.rel = 'noopener'; a.textContent = `${year}`; a.title = `Photo ${id}`; if (i) li.append(' '); li.append(a); }); return li; }));
    list.closest('details').hidden = false;
  }
}

function skin(map, at) {
  const m = new THREE.MeshStandardMaterial({ map, roughness: .85, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  m.customProgramCacheKey = () => 'photo2';
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, shade, { uAt: at, uNight: shared.uNight });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float marked; varying vec3 vAt; varying vec3 vN; varying float vMarked;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position; vN = normal; vMarked = marked;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vAt; varying vec3 vN; varying float vMarked; uniform vec4 uAt; uniform float uNight; ${NOISE} ${SURFACE} ${MIRROR} float glass;`)
      .replace('#include <map_fragment>', `vec4 shot = texture2D(map, uAt.xy + vMapUv * uAt.zw); if (shot.a < (vMarked > .5 ? .2 : .45)) discard;
        glass = clamp((1. - shot.a) * 3., 0., 1.) * (vMarked > .5 ? 1. : smoothstep(.45, .6, shot.a)); diffuseColor.rgb = shot.rgb;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(.85, .16, glass);')
      // Some windows are lit after dark. Where they are marked, each has its own turn, in the picture's alpha.
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        vec3 side = normalize(cross(vec3(0., 1., 0.), vN)); vec2 pane = floor(vec2(dot(vAt, side) / 3.1, vAt.y / 3.7)); float lit = step(vAt.y < 4.5 ? .25 : .55, h21(pane + 7.));
        if (vMarked > .5) {
          float turn = clamp((shot.a - .4) / .237, 0., 1.), on = smoothstep(turn - .02, turn + .02, uNight * .56 - .02), room = dot(shot.rgb, vec3(.21, .72, .07));
          totalEmissiveRadiance += on * glass * clamp(pow(room / .06, 1.5), .12, 2.6) * (.7 + .5 * fract(turn * 17.)) * mix(vec3(.25, .165, .075), vec3(.225, .19, .125), step(1.55, vMarked));
        } else totalEmissiveRadiance += uNight * glass * lit * min(shot.rgb, .22) * vec3(1.7, 1.4, 1.05);`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        vec3 shut = shutIn(vAt.xz + vN.xz * 5.); float open = 1. - smoothstep(.1, .8, shut.r) * .22 * exp(-vAt.y / 16.); reflectedLight.indirectDiffuse *= open; reflectedLight.indirectSpecular *= open;
        if (glass > .01 && uMirror.x > .01) { vec3 out_ = normalize(vAt - cameraPosition), r = reflect(out_, vN); float F = .05 + .8 * pow(1. - clamp(-dot(out_, vN), 0., 1.), 5.); reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, street(vAt, r) * F, glass * uMirror.x); }`);
  };
  return m;
}
