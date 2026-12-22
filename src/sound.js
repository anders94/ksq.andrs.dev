// All sounds are made here, on the spot: wind, tyres, the freewheel, a bell.
export class Sound {
  constructor() { this.on = true; }
  start() {
    if (this.ctx) return void this.ctx.resume(); const c = this.ctx = new AudioContext(), out = this.out = c.createGain(); out.gain.value = this.on ? .6 : 0; out.connect(c.destination);
    const b = c.createBuffer(1, c.sampleRate * 3, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; this.noise = b;
    const loop = (type, f, q) => { const s = c.createBufferSource(), n = c.createBiquadFilter(), g = c.createGain(); s.buffer = b; s.loop = true; n.type = type; n.frequency.value = f; n.Q.value = q; g.gain.value = 0; s.connect(n).connect(g).connect(out); s.start(0, Math.random() * 3); return { n, g }; };
    this.wind = loop('bandpass', 420, .5); this.tyre = loop('lowpass', 210, .4); this.city = loop('lowpass', 130, .3); this.next = 0;
  }
  ride(v, coasting, night) {
    if (!this.ctx) return; const t = this.ctx.currentTime, k = Math.min(1, Math.abs(v) / 11); this.wind.g.gain.setTargetAtTime(k * k * .3, t, .2); this.wind.n.frequency.setTargetAtTime(300 + k * 700, t, .2); this.tyre.g.gain.setTargetAtTime(k * .5, t, .1); this.city.g.gain.setTargetAtTime(night ? .14 : .3, t, 1);
    if (coasting && v > .8 && t > this.next) { this.hit(3600, .025, .018); this.next = t + Math.max(.035, .34 / v); }
  }
  hit(f, vol, len) { if (!this.ctx) return; const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), n = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; n.type = 'bandpass'; n.frequency.value = f; n.Q.value = 2; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0001, t + len); s.connect(n).connect(g).connect(this.out); s.start(t, Math.random() * 2, len + .02); }
  tone(list, len, vol, type = 'sine') { if (!this.ctx) return; const c = this.ctx, t = c.currentTime; for (const [f, k, w = 0] of list) { const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0, t + w); g.gain.linearRampToValueAtTime(vol * k, t + w + .004); g.gain.exponentialRampToValueAtTime(.0001, t + w + len); o.connect(g).connect(this.out); o.start(t + w); o.stop(t + w + len); } }
  bell() { this.tone([[2093, 1], [2110, .6], [4720, .35], [6980, .15], [2093, .9, .14], [4720, .3, .14]], 1.3, .2); }
  honk(d) { this.tone([[392, 1], [494, 1]], .35, Math.min(.09, 1 / (d + 6)), 'sawtooth'); }
  toggle() { this.on = !this.on; if (this.out) this.out.gain.setTargetAtTime(this.on ? .6 : 0, this.ctx.currentTime, .05); return this.on; }
}
