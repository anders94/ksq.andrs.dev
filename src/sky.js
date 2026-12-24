// Sky, sun and haze, for four times of day.
import * as THREE from 'three';

export const TIMES = [
  { name: 'Afternoon', sun: [-.62, .52, .58], light: 0xfff0d8, power: 3.6, fill: 1.9, top: 0x2f66a8, low: 0xb8cbd8, haze: 0xb4c3cd, night: 0, exposure: .98 },
  { name: 'Golden hour', sun: [-.86, .2, .46], light: 0xffc88e, power: 3.4, fill: 1.5, top: 0x46689a, low: 0xe6c3a0, haze: 0xc3b4a8, night: .3, exposure: .98 },
  { name: 'Night', sun: [.4, .7, .5], light: 0x93a9d8, power: .28, fill: 2.6, top: 0x0a1122, low: 0x35394a, haze: 0x1d2230, night: 1, exposure: 1.5 },
  { name: 'Morning', sun: [.78, .36, .42], light: 0xffe3bd, power: 3.2, fill: 1.6, top: 0x4a7fb8, low: 0xd8dcd8, haze: 0xc6cfd4, night: .05, exposure: .98 },
];
export const shared = { uNight: { value: 0 }, uTime: { value: 0 } };

export class Sky {
  constructor(renderer, scene) {
    this.renderer = renderer; this.scene = scene;
    this.uniforms = { uTop: { value: new THREE.Color() }, uLow: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3() }, uGlow: { value: new THREE.Color() }, uNight: shared.uNight, uTime: shared.uTime };
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false, uniforms: this.uniforms,
      vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.); }',
      fragmentShader: `varying vec3 d; uniform vec3 uTop, uLow, uSun, uGlow; uniform float uNight, uTime;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.), f.x), f.y); }
        float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a * n(p); p = p * 2.03 + 7.1; a *= .5; } return s; }
        void main(){
          vec3 v = normalize(d); float y = max(v.y, 0.), s = max(dot(v, uSun), 0.);
          vec3 c = mix(uLow, uTop, pow(y, .5));
          c += uGlow * (pow(s, 6.) * .16 + pow(s, 60.) * .3) * (1. - uNight * .9);
          c += uGlow * smoothstep(.9994, .9997, s) * mix(14., .8, step(.9, uNight));
          if (v.y > .02) {
            vec2 p = v.xz / (v.y + .12) * 1.3 + uTime * .004;
            float k = smoothstep(.52, .8, fbm(p)) * smoothstep(.02, .2, v.y), lit = fbm(p + uSun.xz * .22);
            c = mix(c, mix(uLow * 1.1 + uGlow * .35, uLow * .72, lit) * (1. - uNight * .6), k * .8);
            c += step(.9985, h(floor(v.xz / (v.y + .4) * 260.))) * step(.9, uNight) * (1. - k) * .6;
          }
          gl_FragColor = vec4(c, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), mat);
    this.dome.frustumCulled = false; this.dome.renderOrder = -10;
    scene.add(this.dome);
    this.sun = new THREE.DirectionalLight(); this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -95, right: 95, top: 95, bottom: -95, near: 10, far: 900 });
    this.sun.shadow.bias = -.0007; this.sun.shadow.normalBias = .14;
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x8a8272, .4);
    scene.add(this.sun, this.sun.target, this.hemi);
    scene.fog = new THREE.FogExp2(0xffffff, .001);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.set(0);
  }
  set(i) {
    this.i = i % TIMES.length; const t = TIMES[this.i], u = this.uniforms;
    this.dir = new THREE.Vector3(...t.sun).normalize();
    u.uTop.value.set(t.top); u.uLow.value.set(t.low); u.uSun.value.copy(this.dir); u.uGlow.value.set(t.light);
    this.sun.color.set(t.light); this.sun.intensity = t.power;
    this.hemi.color.set(t.low).lerp(new THREE.Color(0xfff1de), .55 * (1 - t.night)); this.hemi.intensity = t.fill;
    this.scene.fog.color.set(t.haze); shared.uNight.value = t.night;
    this.renderer.toneMappingExposure = t.exposure;
    // The sky lights the streets and is what the windows and the river mirror.
    const only = new THREE.Scene(); only.add(this.dome);
    this.env?.dispose(); this.env = this.pmrem.fromScene(only, .01);
    this.scene.add(this.dome); this.scene.environment = this.env.texture; this.scene.environmentIntensity = .68;
    return t;
  }
  follow(p, height, veil = 0) { // veil: how much thicker the haze is, on the way down from the clouds
    // Shadows move in whole steps of the shadow picture, or their edges would crawl.
    const step = 190 / 2048 * 8, x = Math.round(p.x / step) * step, z = Math.round(p.z / step) * step;
    this.sun.target.position.set(x, 0, z);
    this.sun.position.set(x, 0, z).addScaledVector(this.dir, 420);
    this.scene.fog.density = THREE.MathUtils.lerp(.00095, .00016, Math.min(1, height / 500)) + veil;
  }
}
