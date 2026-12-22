// The bike: how it rides, how it looks, and where the eyes are.
import * as THREE from 'three';
import { foot } from './map.js';
import { bikeFrame, wheel, bars, hands, rider, merge, tube, box } from './shapes.js';

export class Bike {
  constructor(map, scene) {
    this.map = map; this.at = new THREE.Vector3(); this.dir = 0; this.v = 0; this.lean = 0; this.steer = 0; this.y = 0; this.vy = 0; this.air = false; this.spin = 0; this.crank = 0; this.miles = 0; this.behind = false; this.lookX = 0; this.lookY = 0; this.bump = 0; this.eye = 1.55; this.slope = 0;
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .5, metalness: .12 }), soft = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .92 });
    const mesh = (g, m = mat) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; return o; };
    this.group = new THREE.Group(); this.group.rotation.order = 'YZX'; this.tilt = new THREE.Group(); this.group.add(this.tilt); scene.add(this.group);
    this.tilt.add(mesh(bikeFrame()));
    this.back = mesh(wheel()); this.back.position.set(-.55, .34, 0); this.tilt.add(this.back);
    this.fork = new THREE.Group(); this.fork.position.set(.42, 1.0, 0); this.tilt.add(this.fork);
    this.front = mesh(wheel()); this.front.position.set(.16, -.66, 0); this.fork.add(this.front, mesh(bars()), mesh(hands(), soft));
    this.body = mesh(rider(), soft); this.tilt.add(this.body);
    this.legs = [-1, 1].map(s => { const t = mesh(tube([0, 0, 0], [0, -.46, 0], .08, 0x2b3647, .06), soft), c = mesh(merge([tube([0, 0, 0], [0, -.44, 0], .058, 0x2b3647, .042), box(.25, .07, .09, .06, -.46, 0, 0xe4e1da)]), soft); this.tilt.add(t, c); return { s, t, c }; });
    this.lamp = new THREE.SpotLight(0xfff1d6, 0, 34, .42, .7, 1.4); this.lamp.position.set(.5, .85, 0); this.lamp.target.position.set(9, -.6, 0); this.group.add(this.lamp, this.lamp.target);
    // The little screen between the bars.
    const c = document.createElement('canvas'); c.width = 256; c.height = 176; this.g = c.getContext('2d'); this.pic = new THREE.CanvasTexture(c); this.pic.colorSpace = THREE.SRGBColorSpace; this.pic.anisotropy = 8;
    const s = new THREE.Mesh(new THREE.PlaneGeometry(.092, .063).rotateX(-Math.PI / 2).rotateY(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: this.pic, toneMapped: false })); s.position.set(-.045, .1592, 0); this.fork.add(s); this.shown = -1;
  }
  put(x, z, dir, up = 0) { this.at.set(x, 0, z); this.dir = dir; this.v = this.lean = this.steer = this.vy = 0; this.y = this.map.level(x, z, up); this.slope = 0; this.lookX = this.lookY = 0; }
  hop() { if (!this.air) { this.vy = 3.1; this.air = true; return true; } }

  /** go −1…1, turn −1…1, fast. Returns what happened: 'hit', 'land' or nothing. */
  ride(dt, go, turn, fast, solids) {
    let what; const top = fast ? 11.5 : 7.4;
    if (!this.air) {
      if (go > 0) this.v += go * Math.max(0, top - this.v) * dt * .62; else if (go < 0) this.v = this.v > .15 ? Math.max(0, this.v - 8.5 * dt) : Math.max(-1.4, this.v - 2.5 * dt);
      this.v -= Math.sign(this.v) * Math.min(Math.abs(this.v), (go ? .05 : .32 + this.v * this.v * .006) * dt);
      this.v -= Math.sin(this.slope) * 9.8 * dt * (go > 0 && this.slope > 0 ? .25 : .6); // it is an e-bike: it helps uphill
      if (this.v > top) this.v -= (this.v - top) * dt * .8;
    }
    this.steer += (turn - this.steer) * Math.min(1, dt * 5.5);
    const rate = this.steer * Math.min(1.9, 7.5 / (Math.abs(this.v) + 1.8)) * Math.min(1, Math.abs(this.v) / 1.2) * Math.sign(this.v || 1);
    if (!this.air) this.dir += rate * dt;
    this.lean += (Math.max(-.5, Math.min(.5, rate * this.v * .085)) - this.lean) * Math.min(1, dt * 6);
    const x0 = this.at.x, z0 = this.at.z, steps = Math.max(1, Math.ceil(Math.abs(this.v) * dt / .15));
    for (let i = 0; i < steps; i++) {
      this.at.x += Math.cos(this.dir) * this.v * dt / steps; this.at.z += Math.sin(this.dir) * this.v * dt / steps;
      if (this.free(solids)) what = 'hit';
    }
    const { map } = this, [a, b, c, d] = map.box; this.at.x = Math.max(a + 6, Math.min(c - 6, this.at.x)); this.at.z = Math.max(b + 6, Math.min(d - 6, this.at.z));
    const gone = Math.hypot(this.at.x - x0, this.at.z - z0); this.miles += gone / 1609.34;
    if (what && gone < Math.abs(this.v) * dt * .6) this.v *= Math.max(0, 1 - dt * 14); // sliding along a wall costs less than riding into it
    const floor = map.floor(this.at.x, this.at.z, this.y);
    if (!this.air && floor < this.y - .5) { this.air = true; this.vy = 0; }
    if (map.hilly(this.at.x, this.at.z)) { const h = o => map.floor(this.at.x + Math.cos(this.dir) * o, this.at.z + Math.sin(this.dir) * o, this.y + .4), rise = Math.max(-.3, Math.min(.3, h(1.2) - h(-1.2))); this.slope += (Math.atan2(rise, 2.4) - this.slope) * Math.min(1, dt * 5); } else this.slope *= Math.exp(-dt * 5);
    if (this.air) { this.vy -= 9.8 * dt; this.y += this.vy * dt; if (this.y <= floor) { this.y = floor; this.air = false; this.bump = Math.min(1, -this.vy / 4); this.vy = 0; what ??= 'land'; } }
    else { if (Math.abs(floor - this.y) > .05 && Math.abs(this.v) > 1) this.bump = Math.max(this.bump, .35); this.y += (floor - this.y) * Math.min(1, dt * 16); }
    this.bump *= Math.exp(-dt * 7); this.spin -= this.v * dt / .34; if (go > 0) this.crank -= Math.max(2.5, this.v * .95) * dt;
    return what;
  }
  /** Pushes the bike out of anything it is in. */
  free(solids) {
    let hit = false; const R = .42;
    for (let k = 0; k < 2; k++) {
      for (const s of this.map.walls.near(this.at.x, this.at.z, R)) { if (this.y + 1.7 < s.y0 || this.y > s.y1) continue; const [x, z] = foot(s, this.at.x, this.at.z), dx = this.at.x - x, dz = this.at.z - z, d = Math.hypot(dx, dz); if (d < R && d > 1e-4) { this.at.x += dx / d * (R - d); this.at.z += dz / d * (R - d); hit = true; } }
      for (const s of solids) { const dx = this.at.x - s.x, dz = this.at.z - s.z, d = Math.hypot(dx, dz), r = s.r + .32; if (d < r && d > 1e-4) { this.at.x += dx / d * (r - d); this.at.z += dz / d * (r - d); hit = true; } }
    }
    return hit;
  }
  pose(t, night = 0) {
    this.lamp.intensity = night * 120;
    const { group, tilt } = this; group.position.set(this.at.x, this.y, this.at.z); group.rotation.y = -this.dir; group.rotation.z = this.slope; tilt.rotation.x = this.lean; tilt.rotation.z = this.air ? Math.max(-.12, Math.min(.16, this.vy * .05)) : 0;
    this.fork.rotation.y = -this.steer * .5 / (1 + Math.abs(this.v) * .22); this.front.rotation.z = this.back.rotation.z = this.spin; this.body.visible = this.behind;
    for (const { s, t: th, c } of this.legs) {
      const a = this.crank + (s > 0 ? Math.PI : 0), px = -.05 + Math.cos(a) * .17, py = .34 + Math.sin(a) * .17 + .06, hx = -.24, hy = 1.0, dx = px - hx, dy = py - hy, d = Math.min(.88, Math.hypot(dx, dy)), base = Math.atan2(dy, dx), k = Math.acos(Math.min(1, (d * d + .46 * .46 - .44 * .44) / (2 * d * .46))), q = base + k, kx = hx + Math.cos(q) * .46, ky = hy + Math.sin(q) * .46;
      th.position.set(hx, hy, s * .1); th.rotation.z = q + Math.PI / 2; c.position.set(kx, ky, s * .1); c.rotation.z = Math.atan2(py - ky, px - kx) + Math.PI / 2;
    }
    const mph = Math.round(Math.abs(this.v) * 2.237);
    if (mph !== this.shown) { this.shown = mph; const g = this.g; g.fillStyle = '#07090b'; g.fillRect(0, 0, 256, 176); g.fillStyle = '#f1f5f2'; g.textAlign = 'right'; g.font = '700 118px system-ui, sans-serif'; g.fillText(mph, 160, 122); g.textAlign = 'left'; g.font = '600 34px system-ui, sans-serif'; g.fillText('mph', 172, 122); for (let i = 0; i < 12; i++) { g.fillStyle = i < mph / 2.2 ? '#7fe0a8' : '#2b3136'; g.fillRect(20 + i * 18.5, 144, 14, 12); } this.pic.needsUpdate = true; }
  }
  see(camera, t) {
    const yaw = this.dir + this.lookX, c = Math.cos(this.dir), s = Math.sin(this.dir);
    if (this.behind) { const r = 4.1; camera.position.set(this.at.x - Math.cos(yaw) * r, this.y + 2.15 + this.lookY * -2 + Math.max(0, -this.slope) * 4, this.at.z - Math.sin(yaw) * r); camera.up.set(0, 1, 0); camera.lookAt(this.at.x + c * 1.2, this.y + 1.25 + this.slope * 1.2, this.at.z + s * 1.2); return; }
    const sway = Math.sin(this.crank) * .012 * Math.min(1, this.v / 3), side = this.lean * .75 + sway, h = this.eye - this.bump * .07;
    camera.position.set(this.at.x - c * .3 - s * side, this.y + h, this.at.z - s * .3 + c * side);
    const pitch = -.2 + this.slope * .8 + this.lookY + this.bump * -.03, p = Math.cos(pitch); camera.up.set(-s * this.lean * .55, 1, c * this.lean * .55).normalize();
    camera.lookAt(camera.position.x + Math.cos(yaw) * p, camera.position.y + Math.sin(pitch), camera.position.z + Math.sin(yaw) * p);
  }
}
