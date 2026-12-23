#!/usr/bin/env node
/** Pictures of a scene from a list of views: node lab/square-3d/shots.mjs <slug> <folder> [view ...] */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

/* AT="x,y,z,tx,ty,tz;…" adds views called at1, at2…: metres east, up and south of the middle, and what to look at */
const AT = (process.env.AT ?? '')
  .split(';')
  .filter(Boolean)
  .map(v => v.split(',').map(Number));
const [slug = 'yosemite-valley', out = 'lab/square-3d/out/shots', ...only] = process.argv.slice(2),
  port = process.env.PORT ?? 8790,
  /* the views any square has: the overview, a low pass over the middle from two sides, and straight down */
  ANY = {
    over: w => w.eye.home(),
    pass: w =>
      (s =>
        w.eye.place(
          [-s * 0.2, w.height(-s * 0.2, s * 0.2) + 130, s * 0.2],
          [s * 0.05, w.height(s * 0.05, -s * 0.05), -s * 0.05],
        ))(w.meta.size),
    back: w =>
      (s =>
        w.eye.place([s * 0.17, w.height(s * 0.17, -s * 0.17) + 110, -s * 0.17], [0, w.height(0, 0) + 10, 0]))(
        w.meta.size,
      ),
    /* on foot in the middle, facing north and a little up */
    walk: w => {
      w.eye.home();
      w.eye.set('walk');
      w.eye.yaw = 0;
      w.eye.pitch = 0.2;
      w.eye.step(0);
    },
    /* low over the square's eastern edge, looking out */
    edge: w => {
      const h = w.meta.size / 2,
        y = w.height(h - 60, 0) + 70;
      w.eye.place([h - 330, y, 60], [h + 400, y - 110, -60]);
    },
    /* on foot where the trees are thickest within 400 m, looking the way the sun shines */
    woods: w => {
      let best = [0, 0, -1];
      for (let i = -8; i <= 8; i++)
        for (let j = -8; j <= 8; j++) {
          const x = i * 50 + 7,
            z = j * 50 + 7,
            t = w.trunk(x, z)?.d ?? 0,
            a = w.ears().around(x, z, 1.7, 12),
            v = t < 3 ? -1 : a.conifers + a.broadleaf;
          if (v > best[2]) best = [x, z, v];
        }
      w.eye.stand(best[0], best[1], 2.4, 0.02);
    },
    down: w => w.eye.place([5, 700, 10], [0, 0, 0]),
  },
  VIEWS =
    slug !== 'yosemite-valley'
      ? ANY
      : {
          woods: ANY.woods,
          edge: ANY.edge,
          over: w => w.eye.home(),
          low: w => w.eye.place([-900, 260, 900], [150, 20, 150]),
          meadow: w => w.eye.stand(150, 150, 0.35, 0.12),
          river: w => w.eye.place([-420, 60, 640], [-250, 5, 420]),
          trees: w => w.eye.stand(152, 96, -0.5, 0.16),
          village: w => w.eye.place([420, 130, -60], [330, 10, -330]),
          top: w => w.eye.place([250, 420, 260], [250, 0, 250]),
          floor: w => w.eye.stand(-150, 330, 0.9, 0.05),
          dusk: w => (w.eye.place([-1100, 330, 700], [300, 120, -200]), w.hour(18.2)),
        };
AT.forEach((v, i) => (VIEWS[`at${i + 1}`] = `w => w.eye.place([${v.slice(0, 3)}], [${v.slice(3)}])`));
const unknown = only.filter(k => !VIEWS[k]);
if (unknown.length) {
  console.error(`${slug} has no view called ${unknown.join(', ')}. It has: ${Object.keys(VIEWS).join(', ')}`);
  process.exit(1);
}
mkdirSync(out, { recursive: true });
const b = await chromium.launch({
    channel: 'chromium',
    args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
  }),
  p = await b.newPage({ viewport: { width: 1440, height: 810 } });
let said = 0;
p.on(
  'console',
  m => ['error', 'warning'].includes(m.type()) && ++said < 5 && console.log(m.type(), m.text().slice(0, 500)),
);
process.on('exit', () => (process.exitCode ||= said ? 1 : 0));
p.on('pageerror', e => console.log('page', e.message));
const t = Date.now();
if (process.env.BARE)
  await p.addInitScript(() =>
    addEventListener('DOMContentLoaded', () =>
      document.head.insertAdjacentHTML('beforeend', '<style>#hud{display:none!important}</style>'),
    ),
  );
await p.goto(`http://127.0.0.1:${port}/?scene=${slug}&shot`);
await p.waitForFunction(() => window.world, null, { timeout: 45000 });
console.log('open in', ((Date.now() - t) / 1000).toFixed(1), 's');
/* HOUR=19.2 sets the sun, in solar time */
if (process.env.HOUR) await p.evaluate(h => window.world.hour(h), +process.env.HOUR);
for (const [k, go] of Object.entries(VIEWS)) {
  if (only.length && !only.includes(k)) continue;
  await p.evaluate(`(${go})(window.world); window.world.frame()`);
  await p.waitForTimeout(900);
  const s = await p.evaluate(() => window.world.stats());
  await p.screenshot({ path: join(out, k + '.jpg'), quality: 88, type: 'jpeg' });
  console.log(k, JSON.stringify(s));
}
await b.close();
