/** Everything you hear is made here from noise and a few sine waves: no recordings, nothing to download. */
import { levels } from './hear';
import type { Around, Levels } from './hear';
import type { Step } from './ears';

type Filter = [BiquadFilterType, number, number];
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)],
  some = (a: number, b: number) => a + Math.random() * (b - a);

function noise(ctx: BaseAudioContext, secs: number, tilt: 'white' | 'pink' | 'brown') {
  const n = Math.round(secs * ctx.sampleRate),
    b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    let p = 0,
      q = 0,
      r = 0,
      l = 0;
    for (let i = 0; i < n; i++) {
      const w = Math.random() * 2 - 1;
      if (tilt === 'white') d[i] = w * 0.5;
      else if (tilt === 'pink') {
        p = 0.99765 * p + w * 0.099;
        q = 0.963 * q + w * 0.2965;
        r = 0.57 * r + w * 1.0527;
        d[i] = (p + q + r + w * 0.1848) * 0.11;
      } else d[i] = (l = (l + 0.02 * w) / 1.02) * 3.2;
    }
    /* the end runs into the start, so the loop has no click */
    const f = Math.round(0.25 * ctx.sampleRate);
    for (let i = 0; i < f; i++) d[i] = d[i] * (i / f) + d[n - f + i] * (1 - i / f);
  }
  return { b, end: secs - 0.25 };
}

export class Sound {
  readonly out: GainNode;
  private room: ConvolverNode;
  private white;
  private pink;
  private brown;
  private bed: Record<'wind' | 'needles' | 'leaves' | 'crickets' | 'hum', GainNode>;
  private flow: { p: PannerNode; g: GainNode; hiss: BiquadFilterNode }[] = [];
  private next = { bird: some(0.5, 3), bubble: 0, owl: some(5, 25), car: some(2, 12) };
  now: Levels | null = null;

  constructor(readonly ctx: BaseAudioContext) {
    const c = ctx,
      cap = c.createDynamicsCompressor();
    this.out = c.createGain();
    this.out.gain.value = 1.7;
    cap.threshold.value = -14;
    cap.ratio.value = 5;
    /* nothing useful lives below 60 Hz, and small speakers only rattle with it */
    const floor = c.createBiquadFilter();
    floor.type = 'highpass';
    floor.frequency.value = 60;
    this.out.connect(floor).connect(cap).connect(c.destination);
    this.white = noise(c, 5.3, 'white');
    this.pink = noise(c, 7.1, 'pink');
    this.brown = noise(c, 6.7, 'brown');
    /* the open air's own echo, long and faint */
    this.room = c.createConvolver();
    const ir = c.createBuffer(2, c.sampleRate * 2.4, c.sampleRate);
    for (let k = 0; k < 2; k++) {
      const d = ir.getChannelData(k);
      for (let i = 0; i < d.length; i++)
        d[i] = (Math.random() * 2 - 1) * Math.exp((-i / c.sampleRate) * 3.4) * (i < 900 ? 0 : 1);
    }
    this.room.buffer = ir;
    const wet = c.createGain();
    wet.gain.value = 0.16;
    this.room.connect(wet).connect(this.out);
    this.bed = {
      wind: this.loop(this.pink, [
        ['highpass', 110, 0.3],
        ['lowpass', 520, 0.5],
      ]),
      needles: this.loop(this.pink, [
        ['bandpass', 720, 0.55],
        ['lowpass', 2600, 0.3],
      ]),
      leaves: this.loop(this.white, [
        ['bandpass', 3100, 0.5],
        ['highpass', 900, 0.3],
      ]),
      crickets: this.chorus(),
      hum: this.loop(this.brown, [['lowpass', 170, 0.5]]),
    };
    for (let i = 0; i < 3; i++) {
      const g = c.createGain(),
        p = this.at(0, 0, -1),
        hiss = c.createBiquadFilter(),
        hissy = c.createGain();
      g.gain.value = 0;
      this.loop(this.brown, [['lowpass', 520, 0.3]], g).gain.value = 0.3;
      this.loop(this.pink, [['bandpass', 1050 + i * 130, 0.45]], g).gain.value = 0.9;
      hiss.type = 'highpass';
      hiss.frequency.value = 2600;
      hissy.gain.value = 0.34;
      this.source(this.white).connect(hiss).connect(hissy).connect(g);
      g.connect(p);
      this.flow.push({ p, g, hiss });
    }
  }
  private source(n: { b: AudioBuffer; end: number }, from = 0) {
    const s = this.ctx.createBufferSource();
    s.buffer = n.b;
    s.loop = true;
    s.loopEnd = n.end;
    s.start(from, Math.random() * n.end);
    return s;
  }
  private loop(n: { b: AudioBuffer; end: number }, f: Filter[], to: AudioNode = this.out) {
    let a: AudioNode = this.source(n);
    for (const [type, hz, q] of f) {
      const b = this.ctx.createBiquadFilter();
      b.type = type;
      b.frequency.value = hz;
      b.Q.value = q;
      a = a.connect(b);
    }
    const g = this.ctx.createGain();
    g.gain.value = 0;
    a.connect(g).connect(to);
    return g;
  }
  /** a place around the head: only its direction counts, loudness is set by distance elsewhere */
  private at(x: number, y: number, z: number, to: AudioNode = this.out) {
    const p = this.ctx.createPanner();
    p.panningModel = 'HRTF';
    p.rolloffFactor = 0;
    p.positionX.value = x * 10;
    p.positionY.value = y * 10;
    p.positionZ.value = z * 10;
    p.connect(to);
    return p;
  }
  /** crickets: short bursts of a high tone, many insects a little out of step */
  private chorus() {
    const c = this.ctx,
      secs = 6,
      b = c.createBuffer(2, secs * c.sampleRate, c.sampleRate);
    for (let k = 0; k < 9; k++) {
      const hz = some(4050, 4900),
        every = secs / Math.round(secs * some(1.7, 2.6)),
        side = Math.random(),
        loud = some(0.02, 0.09),
        shift = Math.random() * every;
      for (let t = 0; t < secs - 0.2; t += every)
        for (let q = 0; q < 3; q++) {
          const from = Math.round((t + (shift % 0.2) + q * 0.042) * c.sampleRate),
            n = Math.round(0.024 * c.sampleRate);
          for (let i = 0; i < n && from + i < b.length; i++) {
            const v = Math.sin((i / c.sampleRate) * hz * 6.283) * Math.sin((i / n) * Math.PI) ** 2 * loud;
            b.getChannelData(0)[from + i] += v * (1 - side * 0.8);
            b.getChannelData(1)[from + i] += v * (0.2 + side * 0.8);
          }
        }
    }
    const s = c.createBufferSource(),
      g = c.createGain();
    s.buffer = b;
    s.loop = true;
    s.start();
    g.gain.value = 0;
    s.connect(g).connect(this.out);
    return g;
  }
  /** a whistled note that slides from one pitch to another */
  private note(t: number, from: number, to: number, secs: number, loud: number, out: AudioNode) {
    const o = this.ctx.createOscillator(),
      g = this.ctx.createGain();
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + secs);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(loud, t + Math.min(0.02, secs * 0.3));
    g.gain.setValueAtTime(loud, t + secs * 0.6);
    g.gain.linearRampToValueAtTime(0, t + secs);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + secs + 0.02);
  }
  /** one made-up song, from somewhere in the trees */
  private bird(t: number) {
    const a = Math.random() * 6.283,
      far = some(0.12, 1),
      p = this.at(Math.sin(a), some(0.2, 0.9), Math.cos(a)),
      dull = this.ctx.createBiquadFilter(),
      loud = 0.05 * (1.15 - far);
    dull.type = 'lowpass';
    dull.frequency.value = 9000 - far * 4500;
    dull.connect(p);
    dull.connect(this.room);
    const n = (d: number, f: number, g: number, s: number, l = 1) =>
      this.note(t + d, f, g, s, loud * l, dull);
    const k = some(0.88, 1.14);
    pick([
      /* two clear whistles, the second lower */
      () => (n(0, 3900 * k, 3850 * k, 0.38), n(0.46, 3350 * k, 3300 * k, 0.42)),
      /* a dry trill */
      () => {
        for (let i = 0; i < 14; i++) n(i * 0.062, (4900 - i * 40) * k, (3900 - i * 40) * k, 0.045, 0.7);
      },
      /* a thrush's unhurried phrases */
      () => {
        let d = 0;
        for (let i = 0; i < 5; i++) {
          const f = some(2100, 3300) * k,
            s = some(0.09, 0.2);
          n(d, f, f * some(0.8, 1.25), s);
          d += s + some(0.03, 0.12);
        }
      },
      /* thin rising calls */
      () => {
        for (let i = 0; i < 3; i++) n(i * 0.22, 5200 * k, 6400 * k, 0.11, 0.6);
      },
    ])();
  }
  private owl(t: number) {
    const a = Math.random() * 6.283,
      p = this.at(Math.sin(a), 0.4, Math.cos(a));
    p.connect(this.room);
    for (const [d, s] of [
      [0, 0.22],
      [0.5, 0.13],
      [0.72, 0.13],
      [1.15, 0.36],
      [1.8, 0.36],
    ])
      this.note(t + d, 345, 325, s, 0.028, p);
  }
  /** a bubble ringing as it rises: the small sounds inside a stream */
  private bubble(t: number, loud: number, to: AudioNode) {
    const o = this.ctx.createOscillator(),
      g = this.ctx.createGain(),
      hz = some(420, 1500),
      s = some(0.02, 0.07);
    o.frequency.setValueAtTime(hz, t);
    o.frequency.linearRampToValueAtTime(hz * some(1.1, 1.5), t + s);
    g.gain.setValueAtTime(loud * some(0.01, 0.05), t);
    g.gain.exponentialRampToValueAtTime(0.0004, t + s);
    o.connect(g).connect(to);
    o.start(t);
    o.stop(t + s);
  }
  private burst(t: number, secs: number, loud: number, f: Filter, to: AudioNode = this.out, rise = 0.004) {
    const s = this.ctx.createBufferSource(),
      b = this.ctx.createBiquadFilter(),
      g = this.ctx.createGain();
    s.buffer = this.white.b;
    [b.type, b.frequency.value, b.Q.value] = f;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(loud, t + rise);
    g.gain.exponentialRampToValueAtTime(0.0001, t + secs);
    s.connect(b).connect(g).connect(to);
    s.start(t, Math.random() * 4, secs + 0.05);
  }
  private car(t: number, near: number) {
    const secs = some(6, 10),
      side = pick([-1, 1]),
      p = this.at(side, 0, 0.3);
    p.positionX.setValueAtTime(side * 10, t);
    p.positionX.linearRampToValueAtTime(-side * 10, t + secs);
    const s = this.source(this.pink, t),
      b = this.ctx.createBiquadFilter(),
      g = this.ctx.createGain();
    g.gain.value = 0;
    b.type = 'lowpass';
    b.frequency.setValueAtTime(350, t);
    b.frequency.linearRampToValueAtTime(1300, t + secs / 2);
    b.frequency.linearRampToValueAtTime(300, t + secs);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16 * near, t + secs / 2);
    g.gain.exponentialRampToValueAtTime(0.0001, t + secs);
    s.connect(b).connect(g).connect(p);
    s.stop(t + secs);
  }
  foot(on: Step, t = this.ctx.currentTime) {
    const v = some(0.75, 1.1);
    if (on === 'road') {
      this.burst(t, 0.07, 0.16 * v, ['lowpass', 480, 0.8]);
      this.burst(t + 0.012, 0.035, 0.05 * v, ['bandpass', 2300, 0.8]);
    } else if (on === 'water') {
      this.burst(t, 0.3, 0.12 * v, ['bandpass', 900, 0.6], this.out, 0.03);
      for (let i = 0; i < 6; i++) this.bubble(t + some(0.03, 0.3), 1.6, this.out);
    } else {
      this.burst(t, 0.09, 0.13 * v, ['lowpass', 300, 0.7]);
      for (let i = 0; i < 4; i++)
        this.burst(t + some(0, 0.12), 0.05, 0.035 * v, ['bandpass', some(1800, 4200), 0.9]);
    }
  }
  /** bring everything to what's around at time t, and line up the single sounds until a moment after */
  tell(t: number, a: Around, look: { x: number; y: number; z: number }, where: { x: number; z: number }) {
    const l = (this.now = levels(a)),
      L = this.ctx.listener,
      to = (p: AudioParam, v: number, s = 0.4) => p.setTargetAtTime(v, t, s),
      gust = 0.62 + 0.24 * Math.sin(t * 0.31) + 0.14 * Math.sin(t * 0.83 + 2) + 0.12 * Math.sin(t * 1.9 + 1);
    if (L.forwardX) {
      to(L.forwardX, look.x, 0.03);
      to(L.forwardY, look.y, 0.03);
      to(L.forwardZ, look.z, 0.03);
    } else L.setOrientation(look.x, look.y, look.z, 0, 1, 0);
    to(this.bed.wind.gain, l.wind * gust * 0.5, 0.7);
    to(this.bed.needles.gain, l.needles * gust * 0.34, 0.6);
    to(this.bed.leaves.gain, l.leaves * gust * gust * 0.16, 0.4);
    to(this.bed.crickets.gain, l.crickets * 0.55, 1);
    to(this.bed.hum.gain, l.hum * 0.34, 1);
    this.flow.forEach((f, i) => {
      const w = a.water[i],
        v = l.water[i] ?? 0;
      to(f.g.gain, v * 0.85 * (0.92 + 0.08 * Math.sin(t * 2.3 + i * 2)));
      /* air dulls the hiss of water that's far off */
      to(f.hiss.frequency, w ? 2200 + Math.min(6000, w.d * 45) : 6000);
      if (!w) return;
      const d = Math.max(1, Math.hypot(w.x - where.x, w.z - where.z));
      to(f.p.positionX, ((w.x - where.x) / d) * 10, 0.15);
      to(f.p.positionY, (-Math.min(a.above, d) / d) * 10, 0.15);
      to(f.p.positionZ, ((w.z - where.z) / d) * 10, 0.15);
    });
    const until = t + 0.35,
      wait = (rate: number) => -Math.log(1 - Math.random() * 0.98) / rate;
    const run = (k: keyof typeof this.next, rate: number, go: (at: number) => void) => {
      if (this.next[k] < t) this.next[k] = t + (rate > 0 ? wait(rate) * Math.random() : 1);
      while (this.next[k] < until) {
        if (rate > 0) go(this.next[k]);
        this.next[k] += rate > 0 ? Math.min(90, wait(rate)) : 1;
      }
    };
    run('bird', l.birds, at => this.bird(at));
    run('owl', l.owls, at => this.owl(at));
    run('car', l.cars, at => this.car(at, 1 / (1 + (a.road / 22) ** 1.2)));
    run('bubble', l.gurgle * 26, at => this.bubble(at, l.gurgle, this.flow[0].p));
  }
}
