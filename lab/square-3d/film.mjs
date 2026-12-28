#!/usr/bin/env node
/**
 * A flight through a scene as a video, with its sound. Needs ffmpeg, and serve.mjs running.
 *
 *   node lab/square-3d/film.mjs <slug> <file.mp4> "<t>,<x>,<y>,<z>,<tx>,<ty>,<tz>[,<hour>]; ..."
 *
 * Each stop is a time in seconds, where the camera is, what it looks at (metres
 * east, up and south of the middle) and the solar hour. It moves smoothly
 * between them. "g+30" as a height means 30 m over the ground there.
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { rmSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { wav } from './wav.mjs';

const [slug, out, plan] = process.argv.slice(2),
  FPS = 30,
  [W, H] = (process.env.SIZE ?? '1280x720').split('x').map(Number);
if (!plan) {
  console.error('usage: film.mjs <slug> <file.mp4> "<t>,<x>,<y>,<z>,<tx>,<ty>,<tz>[,<hour>]; ..."');
  process.exit(2);
}
const b = await chromium.launch({
    channel: 'chromium',
    args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
  }),
  p = await b.newPage({ viewport: { width: W, height: H } });
p.on('pageerror', e => (console.log('page error:', e.message), (process.exitCode = 1)));
await p.addInitScript(() =>
  addEventListener('DOMContentLoaded', () =>
    document.head.insertAdjacentHTML('beforeend', '<style>#hud{display:none!important}</style>'),
  ),
);
await p.goto(`http://127.0.0.1:${process.env.PORT ?? 8790}/?scene=${slug}&shot`);
await p.waitForFunction(() => window.world, null, { timeout: 45000 });
/* the camera at every frame: a smooth curve through the stops */
const n = await p.evaluate(
  ({ plan, FPS }) => {
    const w = window.world,
      stops = plan
        .split(';')
        .filter(s => s.trim())
        .map(s => {
          const v = s.trim().split(',');
          for (const [x, y, z] of [
            [1, 2, 3],
            [4, 5, 6],
          ])
            if (v[y].startsWith('g+')) v[y] = w.height(+v[x], +v[z]) + +v[y].slice(2);
          return v.map(Number);
        });
    for (const s of stops) s[7] ??= w.photoHour;
    const at = (t, k) => {
        let i = stops.findIndex(s => s[0] > t) - 1;
        if (i < 0) i = t < stops[0][0] ? 0 : stops.length - 2;
        const [a, b] = [stops[i], stops[i + 1]],
          [o, c] = [stops[i - 1] ?? a, stops[i + 2] ?? b],
          u = Math.min(1, (t - a[0]) / (b[0] - a[0])),
          h = b[0] - a[0],
          m0 = o === a ? 0 : ((b[k] - o[k]) / (b[0] - o[0])) * h,
          m1 = c === b ? 0 : ((c[k] - a[k]) / (c[0] - a[0])) * h;
        return (
          a[k] * (2 * u ** 3 - 3 * u ** 2 + 1) +
          m0 * (u ** 3 - 2 * u ** 2 + u) +
          b[k] * (3 * u ** 2 - 2 * u ** 3) +
          m1 * (u ** 3 - u ** 2)
        );
      },
      n = Math.round(stops.at(-1)[0] * FPS);
    window.film = Array.from({ length: n }, (_, i) => [1, 2, 3, 4, 5, 6, 7].map(k => at(i / FPS, k)));
    return n;
  },
  { plan, FPS },
);
/* --- sound first: what there is to hear along the way --- */
const sound = out + '.wav';
await p
  .click('#sound', { force: true })
  .catch(() => p.evaluate(() => document.querySelector('#sound').click()));
await p.waitForFunction(() => window.soundscape?.now, null, { timeout: 10000 });
const pcm = await p.evaluate(
  async ({ FPS }) => {
    const w = window.world,
      f = window.film,
      T = f.length / FPS,
      lead = 2,
      c = new OfflineAudioContext(2, 44100 * (T + lead), 44100),
      s = new window.soundscape.constructor(c);
    for (let t = 0; t < T + lead; t += 0.2) {
      const [x, y, z, tx, , tz, h] = f[Math.min(f.length - 1, Math.max(0, Math.round((t - lead) * FPS)))],
        d = Math.hypot(tx - x, tz - z) || 1;
      s.tell(
        t,
        w.ears().around(x, z, Math.max(1.7, y - w.height(x, z)), h),
        { x: (tx - x) / d, y: 0, z: (tz - z) / d },
        { x, z },
      );
    }
    const o = await c.startRendering(),
      L = o.getChannelData(0).subarray(lead * 44100),
      R = o.getChannelData(1).subarray(lead * 44100),
      i16 = new Int16Array(L.length * 2);
    let peak = 0;
    for (const v of [L, R]) for (const a of v) peak = Math.max(peak, Math.abs(a));
    /* phone speakers are small: bring it up, but never more than fourfold */
    const gain = Math.min(4, 0.85 / Math.max(peak, 0.01));
    for (let i = 0; i < L.length; i++) {
      i16[i * 2] = L[i] * gain * 32767;
      i16[i * 2 + 1] = R[i] * gain * 32767;
    }
    let bin = '';
    const u = new Uint8Array(i16.buffer);
    for (let i = 0; i < u.length; i += 32768) bin += String.fromCharCode(...u.subarray(i, i + 32768));
    return btoa(bin);
  },
  { FPS },
);
writeFileSync(sound, wav(Buffer.from(pcm, 'base64')));
/* --- then the pictures, straight into the encoder --- */
const enc = spawn(
  'ffmpeg',
  `-y -loglevel error -f image2pipe -framerate ${FPS} -c:v mjpeg -i - -i`
    .split(' ')
    .concat(sound)
    .concat(
      `-c:v libx264 -preset medium -crf ${process.env.CRF ?? 22} -pix_fmt yuv420p -c:a aac -b:a 160k -shortest -movflags +faststart`.split(
        ' ',
      ),
    )
    .concat(out),
  { stdio: ['pipe', 'inherit', 'inherit'] },
);
const t0 = Date.now();
for (let i = 0; i < n; i++) {
  const jpg = await p.evaluate(
    ({ i, FPS }) => {
      const w = window.world,
        f = window.film[i];
      if (i === 0 || Math.abs(f[6] - window.lastHour) > 0.004) w.hour((window.lastHour = f[6]));
      w.pose(f.slice(0, 3), f.slice(3, 6), i ? 1 / FPS : 0);
      return document.querySelector('#c').toDataURL('image/jpeg', 0.93).split(',')[1];
    },
    { i, FPS },
  );
  if (!enc.stdin.write(Buffer.from(jpg, 'base64'))) await once(enc.stdin, 'drain');
}
enc.stdin.end();
await once(enc, 'close');
rmSync(sound);
await b.close();
console.log(`${out}: ${(n / FPS).toFixed(0)} s, ${n} frames in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
