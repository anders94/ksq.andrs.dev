// Shadows of the street lamps. After dark all that stands or moves near the player is pressed flat on the ground, away from
// each of the two lamps that light it most, in a picture seen from above. Where that is marked, their light is taken away.
import * as THREE from 'three';
import { light } from './lamps.js';
import { BEND } from './people.js';
import { shared } from './sky.js';

const HALF = 34; // metres each way

export class Shadows {
  constructor(renderer, street, traffic, bike, touch) {
    this.renderer = renderer; this.scene = new THREE.Scene(); this.scene.matrixWorldAutoUpdate = false; this.pairs = []; this.cam = new THREE.Camera(); this.bike = bike; const size = this.size = touch ? 512 : 1024;
    this.target = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); light.uCast.value = this.target.texture;
    this.which = { value: 0 }; this.turn = 0; this.foot = { value: new THREE.Vector3() };
    const thing = this.press({}), hub = this.press({ sole: .34 }), body = this.press({ bend: true }), mine = this.press({ own: true }), me = this.press({ own: true, bend: true });
    const add = (m, mat) => { const c = m.isInstancedMesh ? new THREE.InstancedMesh(m.geometry, mat, 0) : new THREE.Mesh(m.geometry, mat); if (m.isInstancedMesh) c.instanceMatrix = m.instanceMatrix; c.frustumCulled = c.matrixAutoUpdate = false; this.scene.add(c); this.pairs.push([m, c]); };
    for (const n of [...street.cars, street.trees, ...street.lamps, street.docks, street.spare, ...(street.things ?? [])]) if (n.meshes[0].castShadow) add(n.meshes[0], thing); // of a tree the trunk and boughs
    add(street.poles, thing); for (const [near, , , far] of traffic.meshes) { add(near, thing); add(far, thing); }
    const r = traffic.riders; for (const m of [r.own, r.hired, r.simple]) add(m, thing); add(r.wheels, hub); for (const m of [...traffic.crowded.meshes, ...r.people.meshes].flat()) add(m, body);
    bike.group.traverse(o => { if (o.isMesh && o.castShadow && o !== bike.hands) add(o, o === bike.legs || o === bike.body ? me : mine); });
  }
  /** What flattens a thing. sole: how high its own middle is off the ground; own: it is part of the player's bike. */
  press({ bend = false, sole = 0, own = false }) {
    return new THREE.ShaderMaterial({ side: THREE.DoubleSide, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      uniforms: { uFirst: light.uFirst, uSecond: light.uSecond, uLampBox: light.uLampBox, uCastAt: light.uCastAt, uWhich: this.which, uFoot: this.foot },
      vertexShader: `${bend ? BEND : ''} uniform sampler2D uFirst, uSecond; uniform vec4 uLampBox, uCastAt; uniform int uWhich; uniform vec3 uFoot; varying float vHigh, vShare;
        void main(){
          vec3 q = position; ${bend ? 'vec3 n = vec3(0., 1., 0.); walk(q, n);' : ''}
          #ifdef USE_INSTANCING
            mat4 to = modelMatrix * instanceMatrix;
          #else
            mat4 to = modelMatrix;
          #endif
          vec3 at = (to * vec4(q, 1.)).xyz, foot = ${own ? 'uFoot' : `to[3].xyz - vec3(0., ${sole.toFixed(2)}, 0.)`};
          vec2 cell = floor((foot.xz - uLampBox.xy) * uLampBox.zw * vec2(textureSize(uFirst, 0))); ivec2 c = ivec2(cell); vec4 l = uWhich < 1 ? texelFetch(uFirst, c, 0) : texelFetch(uSecond, c, 0);
          vec2 lamp = uLampBox.xy + (cell + .5) / (uLampBox.zw * vec2(textureSize(uFirst, 0))) + (l.rg * 255. - 128.) / 127. * ${light.FAR.toFixed(1)}; float tall = max(1., l.b * 32. - 8. - foot.y), h = max(0., at.y - foot.y);
          vHigh = h / tall; vShare = l.a; float t = min(vHigh, .9); vec2 on = at.xz + (at.xz - lamp) * t / (1. - t);
          gl_Position = l.a < .02 ? vec4(3., 3., 0., 1.) : vec4((on - uCastAt.xy) / uCastAt.z, 0., 1.);
        }`,
      fragmentShader: 'uniform int uWhich; varying float vHigh, vShare; void main(){ if (vHigh > .82) discard; float k = vShare * (1. - .55 * smoothstep(.1, .82, vHigh)); gl_FragColor = uWhich < 1 ? vec4(k, 0., 0., 1.) : vec4(0., k, 0., 1.); }' });
  }
  /** Once a frame, before the picture is made. */
  update(camera, on) {
    const at = light.uCastAt.value; at.w = on && shared.uNight.value > .5 ? 1 : 0;
    this.renderer.shadowMap.autoUpdate = !at.w || this.turn++ % 3 === 0; if (!at.w) return; // the moon's faint shadows need not keep up
    // The picture lies ahead of the eye, and moves in whole steps of its grain, or the edges would crawl.
    const e = camera.matrixWorld.elements, l = Math.hypot(e[8], e[10]) || 1, step = 2 * HALF / this.size * 8, { bike, renderer: r, target } = this; at.x = Math.round((camera.position.x - e[8] / l * HALF * .72) / step) * step; at.y = Math.round((camera.position.z - e[10] / l * HALF * .72) / step) * step; at.z = HALF;
    this.foot.value.set(bike.at.x, bike.map.floor(bike.at.x, bike.at.z, bike.y), bike.at.z); bike.group.updateMatrixWorld();
    for (const [m, c] of this.pairs) if (m.isInstancedMesh) { c.count = m.count; c.visible = m.count > 0; c.matrixWorld.copy(m.matrixWorld); } else c.matrixWorld.copy(m.matrixWorld);
    const alpha = r.getClearAlpha(), hue = r.getClearColor(new THREE.Color()), auto = r.autoClear; r.setClearColor(0, 0); r.setRenderTarget(target);
    for (const k of [0, 1]) { this.which.value = k; r.autoClear = !k; target.texture.generateMipmaps = !!k; r.render(this.scene, this.cam); }
    r.setRenderTarget(null); r.autoClear = auto; r.setClearColor(hue, alpha);
  }
}
