import * as THREE from 'three';
import { loadMap } from './map.js';
import { Sky, shared } from './sky.js';
import { ground, water, buildings, paint } from './city.js';
import { Bridges } from './bridges.js';
import { landmarks } from './landmarks.js';
import { Shops } from './shops.js';
import { Street } from './street.js';
import { lit } from './lamps.js';
import { Shadows } from './shadows.js';
import { Things, loadThings } from './things.js';
import { Traffic } from './traffic.js';
import { Bike } from './bike.js';
import { surfaces, Mirror } from './surface.js';
import { loadPhotos, Photos } from './photos.js';
import { Sound } from './sound.js';

const $ = s => document.querySelector(s), canvas = $('#view'), touch = matchMedia('(pointer: coarse)').matches, still = matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Lets the page show how far things are before the next long piece of work; a page in the background draws nothing, so don't wait for that. */
const breath = (at, what) => { if (what) { $('#wait .line').style.setProperty('--at', at); $('#wait span').textContent = what; } return new Promise(r => { const go = () => { clearTimeout(late); setTimeout(r); }, late = setTimeout(go, 120); requestAnimationFrame(() => requestAnimationFrame(go)); }); };

async function begin() {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const wait = loadPhotos(), stuff = loadThings(), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(62, 1, .06, 9000), map = await loadMap(stuff.then(t => t?.pads ?? [])), things = await stuff, photos = new Photos(await wait, map, scene, renderer, touch); await breath(1, 'Laying out the streets');
  surfaces(map); await breath(); const sky = new Sky(renderer, scene), mirror = new Mirror(renderer, scene, touch ? 128 : 256); const land_ = ground(map), haze = () => land_.userData.haze.color.copy(scene.fog.color); haze(); scene.add(land_, water(map), paint(map)); const bridges = new Bridges(map, scene, land_.userData.mat); await breath(2, 'Putting up the buildings');
  const town = buildings(map); scene.add(town, landmarks(map, town.userData.mat)); await breath(3, 'Planting the trees');
  const street = new Street(map, scene, things), traffic = new Traffic(map, street, scene, touch ? 34 : 64, touch ? 70 : 140, touch ? 14 : 28), bike = new Bike(map, scene), sound = new Sound(); const shops = new Shops(map, scene, town.userData.mat, street); street.posts = [...bridges.posts, ...shops.posts]; new Things(things, map, scene, street, touch); lit(scene); const shadows = new Shadows(renderer, street, traffic, bike, touch);

  await breath(4, 'Coming down');
  photos.credit($('#photos'), $('#sources'));
  // ---------------------------------------------------------------- state
  let mode = 'map', t = 0, fly = null, down = null, name = '', toastTimer; const keys = new Set(), eye = { x: 60, z: 140, far: 1250, turn: -.35, tip: .82 }, been = new Set(JSON.parse(localStorage.getItem('been') ?? '[]')), hold = { on: false, x: 0, y: 0 }, stick = { go: 0, turn: 0 };
  const toast = (s, ms = 3500) => { const e = $('#toast'); e.textContent = s; e.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => e.classList.remove('on'), ms); };
  $('#how').textContent = touch ? 'Choose a place, or tap anywhere. Pinch to come closer, drag to move.' : 'Choose a place, or click anywhere. Scroll to come closer, drag to move.';
  const show = m => { mode = m; document.body.classList.toggle('map', over()); document.body.classList.toggle('ride', !over()); document.body.classList.toggle('above', m === 'above'); }, over = () => mode === 'map' || mode === 'above'; // above: still coming down from the clouds

  const labels = map.places.map(p => { const b = document.createElement('button'); b.textContent = p.name; b.title = p.note; b.classList.toggle('been', been.has(p.name)); b.onclick = () => land(p.rx, p.rz, p.dir, p); $('#labels').append(b); return { p, b, w: 0 }; });

  const overlook = (far = eye.far, tip = eye.tip) => { // where the camera is, looking down at the map
    const y = Math.sin(tip) * far, r = Math.cos(tip) * far; camera.up.set(0, 1, 0); camera.position.set(eye.x + Math.sin(eye.turn) * r, y, eye.z + Math.cos(eye.turn) * r); camera.lookAt(eye.x, 0, eye.z);
  };
  const pose = () => ({ p: camera.position.clone(), q: camera.quaternion.clone() });
  function land(x, z, dir, place) {
    name = '';    sound.start(); bike.put(x, z, dir, map.nearest(x, z, 30)?.edge.up); clearSpot(); overlook(); const a = pose(); bike.see(camera, 0); const b = pose(); show('fly'); canvas.focus();
    street.update(bike.at, t, 0, true); traffic.cars.forEach(c => c.live = false); traffic.people.forEach(p => p.live = false); traffic.riders.list.forEach(c => c.live = false); traffic.update({ x: bike.at.x, y: bike.y, z: bike.at.z, flying: true }, 0, true);
    fly = { a, b, t: 0, len: still ? .01 : 2.6, then: () => { show('ride'); if (place) arrive(place); toast(`${place ? `${place.name}\n${place.note}\n\n` : ''}${touch ? 'Hold anywhere to pedal, slide to steer' : 'W or ↑ to pedal, A D or ← → to steer, S or ↓ to brake, Shift to go faster'}`, 6000); } };
  }
  // Never start inside a parked car or a wall.
  function clearSpot() { for (let i = 0; i < 12; i++) if (!bike.free(street.solids(bike.at.x, bike.at.z, bike.y))) break; }
  function arrive(p) { if (been.has(p.name)) return false; been.add(p.name); try { localStorage.setItem('been', JSON.stringify([...been])); } catch { } labels.find(l => l.p === p).b.classList.add('been'); return true; }
  function rise() {
    if (mode !== 'ride') return; const a = pose(); eye.x = bike.at.x; eye.z = bike.at.z; eye.far = 700; overlook(); const b = pose(); show('fly'); $('#street').textContent = name = ''; fly = { a, b, t: 0, len: still ? .01 : 2, up: true, then: () => show('map') };
  }

  // ---------------------------------------------------------------- controls
  const act = {
    map: () => rise(), view: () => { if (mode === 'ride') bike.behind = !bike.behind; }, time: () => { toast(sky.set(sky.i + 1).name, 1500); haze(); mirror.again(); }, bell: () => { if (mode === 'ride') { sound.start(); sound.bell(); } },
    hop: () => { if (mode === 'ride' && bike.hop()) sound.hit(500, .12, .06); }, sound: () => toast(sound.toggle() ? 'Sound on' : 'Sound off', 1500), credits: () => $('#credits').showModal(), hide: () => document.body.classList.toggle('bare')
  };
  document.querySelectorAll('[data-do]').forEach(b => b.onclick = () => { act[b.dataset.do](); b.blur(); });
  const does = { KeyM: 'map', KeyC: 'view', KeyT: 'time', KeyQ: 'bell', Space: 'hop', KeyN: 'sound', KeyH: 'hide' };
  addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey || $('#credits').open || (e.target.tagName === 'BUTTON' && (e.code === 'Space' || e.code === 'Enter'))) return;
    if (mode === 'above') return;
    keys.add(e.code); if (does[e.code] && !e.repeat) act[does[e.code]](); if (/^(Arrow|Space)/.test(e.code)) e.preventDefault();
  });
  addEventListener('keyup', e => keys.delete(e.code)); addEventListener('blur', () => { keys.clear(); hold.on = false; });

  const fingers = new Map(), ray = new THREE.Raycaster(), floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3(); let moved = 0, gap = 0;
  const onGround = (x, y) => { ray.setFromCamera(new THREE.Vector2(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2), camera); return ray.ray.intersectPlane(floor, hit) && hit.clone(); };
  canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); fingers.set(e.pointerId, [e.clientX, e.clientY]); if (fingers.size === 1) { moved = 0; Object.assign(hold, { on: true, x: e.clientX, y: e.clientY, touch: e.pointerType !== 'mouse' }); } gap = 0; sound.start(); });
  canvas.addEventListener('pointermove', e => {
    const f = fingers.get(e.pointerId); if (!f) return; const dx = e.clientX - f[0], dy = e.clientY - f[1]; moved += Math.abs(dx) + Math.abs(dy);
    if (mode === 'map') {
      if (fingers.size === 1 && !(e.buttons & 2)) { const a = onGround(...f), b = onGround(e.clientX, e.clientY); if (a && b && a.distanceTo(b) < 1500) { eye.x += a.x - b.x; eye.z += a.z - b.z; bound(); } }
      else if (fingers.size === 1) { eye.turn -= dx * .005; eye.tip = Math.max(.35, Math.min(1.5, eye.tip + dy * .004)); }
      f[0] = e.clientX; f[1] = e.clientY;
      if (fingers.size === 2) { const [a, b] = [...fingers.values()], g = Math.hypot(a[0] - b[0], a[1] - b[1]); if (gap) zoom(gap / g); gap = g; }
    } else { f[0] = e.clientX; f[1] = e.clientY; if (mode === 'ride' && !hold.touch) { bike.lookX += dx * .004; bike.lookY = Math.max(-.7, Math.min(.7, bike.lookY - dy * .003)); } }
  });
  const lift = e => { const f = fingers.get(e.pointerId); fingers.delete(e.pointerId); gap = 0; if (!fingers.size) hold.on = false; if (mode === 'map' && f && moved < 8 && e.type === 'pointerup') { const p = onGround(e.clientX, e.clientY), n = p && map.nearest(p.x, p.z, 160); if (n) { const e2 = n.edge, off = Math.min(2.2, e2.R * .5), d = n.dir; land(n.x - Math.sin(d) * off, n.z + Math.cos(d) * off, d); } else toast('No street there. Try nearer to a road.', 1800); } };
  canvas.addEventListener('pointerup', lift); canvas.addEventListener('pointercancel', lift); canvas.addEventListener('contextmenu', e => e.preventDefault());
  const bound = () => { const [a, b, c, d] = map.box; eye.x = Math.max(a, Math.min(c, eye.x)); eye.z = Math.max(b, Math.min(d, eye.z)); }, zoom = k => eye.far = Math.max(160, Math.min(2300, eye.far * k));
  canvas.addEventListener('wheel', e => { e.preventDefault(); if (mode === 'map') zoom(Math.exp(e.deltaY * .0012)); }, { passive: false });

  // ---------------------------------------------------------------- picture
  let ratio = Math.min(devicePixelRatio, touch ? 1.5 : 2), slow = 0, count = 0;
  const size = () => { renderer.setPixelRatio(ratio); renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.fov = innerWidth < innerHeight ? 78 : 62; camera.updateProjectionMatrix(); };
  addEventListener('resize', size); size();
  const mini = $('#mini').getContext('2d');
  function little() {
    const k = 1.05; mini.setTransform(1, 0, 0, 1, 0, 0); mini.fillStyle = '#c8c5bc'; mini.fillRect(0, 0, 320, 320); mini.translate(160, 190); mini.rotate(-bike.dir - Math.PI / 2); mini.scale(k, k);
    mini.drawImage(map.picture, map.box[0] - bike.at.x, map.box[1] - bike.at.z);
    mini.fillStyle = '#2468a0'; for (const d of map.docks) { const x = d.x - bike.at.x, z = d.z - bike.at.z; if (x * x + z * z < 50000) mini.fillRect(x - 3, z - 3, 6, 6); }
    mini.setTransform(1, 0, 0, 1, 160, 190); mini.fillStyle = '#d0342c'; mini.strokeStyle = '#fff'; mini.lineWidth = 3; mini.beginPath(); mini.moveTo(0, -14); mini.lineTo(10, 11); mini.lineTo(0, 5); mini.lineTo(-10, 11); mini.closePath(); mini.stroke(); mini.fill();
  }
  const v = new THREE.Vector3();
  function tags() {
    const taken = [];
    for (const l of labels) { v.set(l.p.x, 45, l.p.z).project(camera); l.w ||= l.b.offsetWidth; let x = (v.x + 1) / 2 * innerWidth, y = (1 - v.y) / 2 * innerHeight - 14; const ok = v.z < 1 && x > -60 && x < innerWidth + 60 && y > 150 && y < innerHeight; l.b.style.display = ok ? '' : 'none'; if (!ok) continue; for (let i = 0; i < 6; i++) { const o = taken.find(q => Math.abs(q.x - x) < (q.w + l.w) / 2 + 4 && Math.abs(q.y - y) < 31); if (!o) break; y = o.y - 32; } taken.push({ x, y, w: l.w }); l.b.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`; }
  }

  function step(dt) {
    t += dt; shared.uTime.value = t; const me = { x: bike.at.x, y: bike.y, z: bike.at.z, flying: mode !== 'ride' };
    if (mode === 'ride') {
      const has = (...k) => k.some(c => keys.has(c)); let go = has('KeyW', 'ArrowUp') ? 1 : has('KeyS', 'ArrowDown') ? -1 : 0, turn = (has('KeyD', 'ArrowRight') ? 1 : 0) - (has('KeyA', 'ArrowLeft') ? 1 : 0), fast = has('ShiftLeft', 'ShiftRight');
      if (hold.on && hold.touch) { const f = [...fingers.values()][0]; if (f) { turn = Math.max(-1, Math.min(1, (f[0] - hold.x) / 90)); go = f[1] - hold.y > 70 ? -1 : 1; fast = hold.y - f[1] > 90; } }
      const pad = navigator.getGamepads?.().find(p => p?.connected); if (pad) { const x = pad.axes[0]; if (Math.abs(x) > .15) turn = x; go = pad.buttons[7]?.value > .1 ? pad.buttons[7].value : pad.buttons[6]?.value > .1 ? -1 : go; }
      const solids = street.solids(me.x, me.z, bike.y); for (const c of traffic.near) for (const o of [-1.35, 0, 1.35]) solids.push({ x: c.x + Math.cos(c.dir) * o, z: c.z + Math.sin(c.dir) * o, r: .92 });
      for (const c of traffic.riders.near) for (const o of [-.4, .4]) solids.push({ x: c.x + Math.cos(c.dir) * o, z: c.z + Math.sin(c.dir) * o, r: .3 });
      const v0 = bike.v, what = bike.ride(dt, go, turn, fast, solids); if (what === 'land') sound.hit(180, .5, .12); else if (what === 'hit' && v0 > 3 && bike.v < v0 * .9) sound.hit(120, .5, .15);
      if (!fingers.size && Math.abs(bike.v) > 1) { bike.lookX *= Math.exp(-dt * 2); bike.lookY *= Math.exp(-dt * 2); }
      sound.ride(bike.v, go <= 0, sky.i === 2);
      const n = map.nearest(bike.at.x, bike.at.z, 28, bike.y)?.edge.name ?? ''; if (n && n !== name) $('#street').textContent = name = n;
      for (const p of map.places) if (Math.hypot(p.x - bike.at.x, p.z - bike.at.z) < 55 && arrive(p)) toast(`${p.name}\n${p.note}\n${been.size} of ${map.places.length} places`, 4500);
    }
    if (!over()) { me.x = bike.at.x; me.z = bike.at.z; for (const c of traffic.update(me, dt)) sound.honk(Math.hypot(c.x - me.x, c.z - me.z)); }
  }
  function draw(dt) {
    bike.pose(t, shared.uNight.value); bike.group.visible = !over(); let veil = 0; land_.userData.mist.visible = camera.position.y > 60; town.userData.skyline.visible = camera.position.y < 200;
    if (down) { // out of the clouds, looking straight down at first; a click or a key hurries it along
      down.t = Math.min(1, down.t + dt / 5.5 * (down.fast ? 5 : 1)); const k = 1 - (1 - down.t) ** 2.6, far = eye.far * (4.4 ** (1 - k)), q = Math.max(0, down.t - .25) / .75; overlook(far, THREE.MathUtils.lerp(1.5, eye.tip, k * k * (3 - 2 * k))); veil = 2.9 * (1 - q) ** 2.2 / far;
      if (down.t >= 1) { down = null; show('map'); $('#cover').classList.add('gone'); }
    } else if (fly) {
      fly.t = Math.min(1, fly.t + dt / fly.len); const k = fly.t * fly.t * (3 - 2 * fly.t), drop = fly.up ? k * k : 1 - (1 - k) ** 2.2; camera.position.lerpVectors(fly.a.p, fly.b.p, k); camera.position.y = THREE.MathUtils.lerp(fly.a.p.y, fly.b.p.y, drop); camera.quaternion.slerpQuaternions(fly.a.q, fly.b.q, fly.up ? k : k * k);
      if (fly.t >= 1) { const f = fly.then; fly = null; f(); }
    } else if (mode === 'map') { const s = eye.far * dt * .7; if (keys.has('ArrowLeft') || keys.has('KeyA')) eye.x -= s; if (keys.has('ArrowRight') || keys.has('KeyD')) eye.x += s; if (keys.has('ArrowUp') || keys.has('KeyW')) eye.z -= s; if (keys.has('ArrowDown') || keys.has('KeyS')) eye.z += s; bound(); overlook(); }
    else bike.see(camera, t);
    const close = !over(), at = close ? bike.at : v.set(eye.x, 0, eye.z).clone(); photos.update(at, close); street.update(at, t, dt); bridges.update(dt, at);
    const near = camera.position.y > 60 ? 4 : .06; if (camera.near !== near) { camera.near = near; camera.updateProjectionMatrix(); }
    const reach = close ? 95 : Math.min(900, eye.far * .75), sc = sky.sun.shadow.camera; if (Math.abs(sc.right - reach) > reach * .1) { sc.left = sc.bottom = -reach; sc.right = sc.top = reach; sc.updateProjectionMatrix(); }
    sky.follow(at, camera.position.y, veil); mirror.update(at, close ? bike.y : 0, dt, [bike.group], mode === 'ride' && ratio > .85); camera.updateMatrixWorld(); shadows.update(camera, close); renderer.render(scene, camera); if (over()) tags(); else if (count++ % 3 === 0) little();
  }

  let last = performance.now();
  const frame = now => {
    const real = (now - last) / 1000, dt = Math.min(.05, real); last = now; step(dt); draw(dt);
    // If the pictures come too slowly for a while, make them a little coarser.
    if (real < .25) { slow = slow * .97 + real * .03; if (slow > .026 && ratio > .8 && now > 6000) { ratio = Math.max(.8, ratio * .85); size(); slow = .016; } }
  };
  // The first pictures are slow, as the graphics card gets everything ready: they are made behind the clouds, and only then does it go down.
  const hurry = () => { if (down) { down.fast = true; $('#cover').classList.add('gone'); } };
  if (still) { show('map'); overlook(); } else { show('above'); down = { t: 0 }; }
  street.update(new THREE.Vector3(eye.x, 0, eye.z), 0, 0, true); for (let i = 0; i < 3; i++) { draw(0); await breath(); }
  $('#cover').classList.add(still ? 'gone' : 'down'); addEventListener('pointerdown', hurry); addEventListener('keydown', hurry); last = performance.now();
  renderer.setAnimationLoop(frame);
  if (import.meta.env.DEV) window.game = { shadows, photos, shops, mirror, map, bridges, bike, sky, traffic, street, eye, camera, renderer, scene, keys, act, land, step, draw, get mode() { return mode; } };
}
begin().catch(e => { console.error(e); $('#wait').classList.add('failed'); $('#wait span').textContent = navigator.onLine === false ? 'You seem to be offline.' : `The streets could not be built: ${e.message}`; });
