#!/usr/bin/env node
/** Short recordings of a scene's sound, to measure and to listen to: node lab/square-3d/clips.mjs <slug> <folder> */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

const [slug, out] = process.argv.slice(2),
  b = await chromium.launch({
    channel: 'chromium',
    args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
  }),
  p = await b.newPage({ viewport: { width: 900, height: 600 } });
p.on('pageerror', e => (console.log('page error:', e.message), (process.exitCode = 1)));
await p.goto(`http://127.0.0.1:${process.env.PORT ?? 8790}/?scene=${slug}&shot`);
await p.waitForFunction(() => window.world, null, { timeout: 45000 });
await p.click('#sound');
await p.waitForFunction(() => window.soundscape?.now, null, { timeout: 10000 });
mkdirSync(out, { recursive: true });
/* spots found from the scene itself: beside the water, back from it, deep in trees, in the thick of town, and high up */
const spots = await p.evaluate(() => {
  const w = window.world,
    e = w.ears(),
    s = w.meta.size,
    all = [];
  for (let i = 0; i < 26; i++)
    for (let j = 0; j < 26; j++) {
      const x = ((i + 0.5) / 26 - 0.5) * s * 0.94,
        z = ((j + 0.5) / 26 - 0.5) * s * 0.94;
      all.push({ x, z, a: e.around(x, z, 1.7, 12) });
    }
  const best = f => all.reduce((m, q) => (f(q.a) > f(m.a) ? q : m)),
    d = a => a.water[0]?.d ?? 999,
    trees = a => a.conifers + a.broadleaf;
  return {
    bank: { ...best(a => -Math.abs(d(a) - 5)), h: 12 },
    'back-60m': { ...best(a => -Math.abs(d(a) - 60) - trees(a) * 0.2), h: 12 },
    'woods-dawn': { ...best(a => trees(a) - (d(a) < 200 ? 200 : 0)), h: 6.4 },
    'woods-noon': { ...best(a => trees(a) - (d(a) < 200 ? 200 : 0)), h: 13 },
    'woods-dusk': { ...best(a => trees(a) - (d(a) < 200 ? 200 : 0)), h: 19.9 },
    town: { ...best(a => a.town - Math.min(1, a.road / 200)), h: 12 },
    high: { x: 0, z: 0, h: 12, up: 500 },
  };
});
for (const [name, q] of Object.entries(spots)) {
  const r = await p.evaluate(async ({ x, z, h, up = 1.7 }) => {
    const w = window.world,
      T = 8,
      c = new OfflineAudioContext(2, 44100 * (T + 2), 44100),
      s = new window.soundscape.constructor(c),
      a = w.ears().around(x, z, up, h);
    for (let t = 0; t < T + 2; t += 0.2) s.tell(t, a, { x: 0, y: 0, z: -1 }, { x, z });
    const o = await c.startRendering(),
      n = T * 44100,
      L = o.getChannelData(0).subarray(88200),
      R = o.getChannelData(1).subarray(88200),
      i16 = new Int16Array(n * 2);
    let sum = 0,
      peak = 0;
    for (let i = 0; i < n; i++) {
      sum += (L[i] ** 2 + R[i] ** 2) / 2;
      peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
      i16[i * 2] = Math.max(-1, Math.min(1, L[i])) * 32767;
      i16[i * 2 + 1] = Math.max(-1, Math.min(1, R[i])) * 32767;
    }
    let bin = '';
    const u = new Uint8Array(i16.buffer);
    for (let i = 0; i < u.length; i += 32768) bin += String.fromCharCode(...u.subarray(i, i + 32768));
    return { pcm: btoa(bin), db: 10 * Math.log10(sum / n + 1e-12), peak, a, l: s.now };
  }, q);
  const pcm = Buffer.from(r.pcm, 'base64'),
    head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + pcm.length, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(2, 22);
  head.writeUInt32LE(44100, 24);
  head.writeUInt32LE(176400, 28);
  head.writeUInt16LE(4, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36);
  head.writeUInt32LE(pcm.length, 40);
  writeFileSync(join(out, name + '.wav'), Buffer.concat([head, pcm]));
  const f = v => (Array.isArray(v) ? v.map(f).join('/') : +v.toFixed(2));
  console.log(
    slug.slice(0, 16).padEnd(17),
    name.padEnd(11),
    `${r.db.toFixed(1)} dB, peak ${r.peak.toFixed(2)}`.padEnd(24),
    `water ${r.a.water.map(w => Math.round(w.d)).join('/') || '-'} m, ${r.a.conifers}+${r.a.broadleaf} trees, road ${Math.round(r.a.road)} m, town ${r.a.town.toFixed(2)} |`,
    Object.entries(r.l)
      .map(([k, v]) => k + ' ' + f(v))
      .join(', '),
  );
}
await b.close();
