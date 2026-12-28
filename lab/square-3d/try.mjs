#!/usr/bin/env node
/** Drives the page as a person would: picks a square on the map, builds it, then uses every control. */
import { chromium } from 'playwright';
const page = `http://127.0.0.1:${process.env.PORT || 8790}/`,
  out = process.argv[2] ?? 'lab/square-3d/out/shots',
  b = await chromium.launch({
    channel: 'chromium',
    args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
  }),
  p = await b.newPage({ viewport: { width: 1280, height: 760 } });
let bad = 0;
/* a browser that stops answering must not keep this waiting for ever */
setTimeout(() => (console.log('FAIL out of time'), process.exit(1)), 240000).unref();
const ok = (what, v) => (console.log((v ? 'ok   ' : 'FAIL ') + what), v || bad++);
p.on('pageerror', e => ok('page error: ' + e.message, false));
p.on('console', m => m.type() === 'error' && ok('console: ' + m.text().slice(0, 200), false));
await p.goto(page);
await p.waitForTimeout(1800);
ok(
  'map tiles drawn',
  (await p.evaluate(
    () => [...document.querySelectorAll('#map img')].filter(i => i.complete && i.naturalWidth).length,
  )) > 8,
);
ok('earlier scenes listed', (await p.locator('#made button').count()) >= 3);
await p.locator('[data-base=USGSImageryOnly]').click();
await p.waitForTimeout(1500);
ok(
  'photo map drawn',
  (await p.evaluate(
    () =>
      [...document.querySelectorAll('#map img')].filter(
        i => i.src.includes('Imagery') && i.complete && i.naturalWidth,
      ).length,
  )) > 8,
);
await p.locator('#find').fill('Harpers Ferry, West Virginia');
await p.locator('#find').press('Enter');
await p.locator('#found button').first().waitFor({ timeout: 15000 });
await p.locator('#found button').first().click();
ok(
  'search moves the map and fills the name',
  (await p.locator('#name').inputValue()).includes('Harpers Ferry'),
);
await p.locator('#find').fill('37.7437, -119.5975');
await p.locator('#find').press('Enter');
const side = () => p.evaluate(() => document.querySelector('.sq').getBoundingClientRect().width),
  was = await side();
await p.locator('#km').fill('1');
ok(
  `square shrinks with the slider (${was.toFixed(0)} to ${(await side()).toFixed(0)} px)`,
  (await side()) < was * 0.5,
);
await p.mouse.move(900, 500);
await p.mouse.down();
await p.mouse.move(820, 470, { steps: 6 });
await p.mouse.up();
await p.waitForTimeout(900);
await p.locator('#name').fill('Picked by hand');
await p.screenshot({ path: out + '/pick.jpg', type: 'jpeg', quality: 88 });
await p.locator('#go').click();
const work = () =>
  p.evaluate(() => ({
    clock: document.querySelector('.clock').textContent,
    rows: [...document.querySelectorAll('#work li')].map(l => [
      l.className,
      l.querySelector('em').textContent,
    ]),
    log: document.querySelector('#work pre').textContent.length,
    /* how much of the square has something drawn in it that isn't the dark it starts as */
    lit: (() => {
      const c = document.querySelector('.sq canvas'),
        d = c?.getContext('2d').getImageData(0, 0, 1000, 1000).data;
      let n = 0;
      if (d) for (let i = 0; i < d.length; i += 400) n += d[i] + d[i + 1] + d[i + 2] > 120;
      return d ? n / (d.length / 400) : 0;
    })(),
    /* the scene's first view: over the middle, looking straight down, north up */
    over: window.world && [...world.eye.cam.position.toArray(), world.eye.cam.up.y],
  }));
await p.waitForTimeout(1500);
const t = Date.now(),
  seen = [];
ok('the square and the way to change it give way to the build', !(await p.locator('#ask').isVisible()));
await p.mouse.move(900, 500);
await p.mouse.wheel(0, -400);
while (Date.now() - t < 150000 && !(await p.locator('#title').isVisible())) {
  seen.push(await work());
  await p.waitForTimeout(250);
}
const last = seen.at(-1);
ok(
  `every source ends with what it found (${last.rows.map(r => r[1]).join(' | ')})`,
  last.rows.length === 6 &&
    last.rows.every(([c, s]) => /ok|none/.test(c) && !/waiting|reading|finding/.test(s)),
);
ok('the clock runs', new Set(seen.map(s => s.clock.split(' ')[0])).size > 3 && last.clock.endsWith('done'));
const lit = Math.max(...seen.map(s => s.lit));
ok(`the square fills in (${(lit * 100).toFixed(0)}% drawn)`, seen[0].lit < lit && lit > 0.8);
ok('the log is there for whoever wants it', last.log > 100);
const high = seen.find(s => s.over)?.over;
ok('the scene starts straight above the square', !!high && Math.hypot(high[0], high[2]) < high[1] * 0.01);
ok(
  `scene opens by itself (${((Date.now() - t) / 1000).toFixed(0)} s)`,
  (await p.locator('#title').textContent()) === 'Picked by hand' && p.url().includes('?scene='),
);
await p.waitForTimeout(7000);
ok(
  'and comes down to the overview',
  await p.evaluate(() => {
    const c = world.eye.cam.position;
    return Math.hypot(c.x, c.z) > world.meta.size * 0.3;
  }),
);
const state = () =>
  p.evaluate(() => ({
    m: world.eye.mode,
    p: world.eye.cam.position.toArray(),
    above: world.eye.above(),
    t: world.stats().trees,
    tri: world.stats().triangles,
  }));
await p.locator('#walk').click();
await p.waitForTimeout(700);
let a = await state();
ok(
  'walk starts clear of trees',
  await p.evaluate(() => {
    const c = world.eye.cam.position,
      t = world.trunk(c.x, c.z);
    return !t || t.d > 4;
  }),
);
ok(
  `walk puts the eye at head height (${a.above.toFixed(2)} m)`,
  a.m === 'walk' && Math.abs(a.above - 1.7) < 0.2,
);
await p.keyboard.down('w');
await p.waitForTimeout(1000);
await p.keyboard.up('w');
let c = await state();
ok(
  `W walks (${Math.hypot(c.p[0] - a.p[0], c.p[2] - a.p[2]).toFixed(1)} m in a second)`,
  Math.hypot(c.p[0] - a.p[0], c.p[2] - a.p[2]) > 2,
);
await p.screenshot({ path: out + '/picked-walk.jpg', type: 'jpeg', quality: 88 });
await p.keyboard.press('Escape');
ok('Esc leaves the walk', (await state()).m === 'orbit');
await p.locator('#home').click();
await p.locator('#tour').click();
a = await state();
await p.waitForTimeout(1500);
c = await state();
ok('Fly moves on its own', c.m === 'fly' && Math.hypot(...c.p.map((v, i) => v - a.p[i])) > 3);
await p.locator('#home').click();
await p.waitForTimeout(500);
await p.screenshot({ path: out + '/picked.jpg', type: 'jpeg', quality: 88 });
const lum = async () =>
  p.evaluate(() => {
    world.frame();
    const g = document.createElement('canvas');
    g.width = 64;
    g.height = 36;
    const x = g.getContext('2d');
    x.drawImage(document.querySelector('#c'), 0, 0, 64, 36);
    return x.getImageData(0, 0, 64, 36).data.reduce((s, v) => s + v, 0);
  });
/* the same trees with all their leaves and as flat pictures, over the pixels both cover */
const twins = await p.evaluate(() => {
  const w = window.world,
    s = w.meta.size,
    grab = (trees, middle) => {
      w.layer('trees', trees);
      w.detail(0, middle);
      w.frame();
      const g = document.createElement('canvas');
      g.width = 480;
      g.height = 285;
      const x = g.getContext('2d');
      x.drawImage(document.querySelector('#c'), 0, 0, 480, 285);
      return x.getImageData(0, 0, 480, 285).data;
    };
  w.eye.place([-s * 0.35, w.height(-s * 0.35, 0) + 90, 0], [s * 0.1, w.height(s * 0.1, 0), 0]);
  const [bare, leafy, flat] = [grab(false, 0), grab(true, 9999), grab(true, 0)],
    sum = [
      [0, 0, 0],
      [0, 0, 0],
    ];
  let n = 0;
  for (let i = 0; i < bare.length; i += 4) {
    const far = a => [0, 1, 2].reduce((q, k) => q + Math.abs(a[i + k] - bare[i + k]), 0) > 24;
    if (!far(leafy) || !far(flat)) continue;
    n++;
    [leafy, flat].forEach((a, j) => [0, 1, 2].forEach(k => (sum[j][k] += (a[i + k] / 255) ** 2.2)));
  }
  w.layer('trees', true);
  w.detail(95, 420);
  w.eye.home();
  w.frame();
  const [a, b] = sum;
  return { n, light: b[1] / a[1], blue: b[2] / b[1] / (a[2] / a[1]) };
});
ok(
  `far trees look like near ones (light ×${twins.light.toFixed(2)}, blue ×${twins.blue.toFixed(2)}, ${twins.n} pixels)`,
  twins.n > 500 && Math.abs(Math.log(twins.light)) < 0.3 && twins.blue < 1.25,
);
for (const l of ['trees', 'built', 'photo']) {
  const one = await lum();
  await p.locator(`[data-layer=${l}]`).click();
  await p.waitForTimeout(150);
  const two = await lum();
  ok(
    `${l} button changes the picture`,
    one !== two && (await p.locator(`[data-layer=${l}]`).getAttribute('aria-pressed')) === 'false',
  );
  await p.locator(`[data-layer=${l}]`).click();
}
await p.locator('#hour').fill('19');
await p.waitForTimeout(300);
ok('sun slider sets the hour', (await p.locator('#hourv').textContent()) === '19:00');
ok('silent until asked', await p.evaluate(() => !window.soundscape));
await p.locator('#sound').click();
await p.waitForFunction(() => window.soundscape?.now, null, { timeout: 8000 }).catch(() => {});
/* timed on the audio clock: a computer's output can take seconds to wake, and that wait isn't ours */
const heard = await p.evaluate(async () => {
  const s = window.soundscape,
    a = s.ctx.createAnalyser(),
    d = new Float32Array(2048),
    t0 = performance.now(),
    c0 = s.ctx.currentTime;
  s.out.connect(a);
  let top = 0,
    first = null,
    wall = null;
  while (performance.now() - t0 < 9000 && s.ctx.currentTime - c0 < 2) {
    await new Promise(r => setTimeout(r, 50));
    a.getFloatTimeDomainData(d);
    top = Math.max(top, Math.hypot(...d) / Math.sqrt(d.length));
    if (top > 0.002 && first === null) {
      first = s.ctx.currentTime - c0;
      wall = (performance.now() - t0) / 1000;
    }
  }
  return { top, first, wall, ran: s.ctx.currentTime - c0 };
});
/* a Mac woken for background work has its speakers off, and the audio clock stands still */
if (heard.ran < 0.05) console.log('skip Sound button: this computer has no audio output just now');
else
  ok(
    `Sound button makes sound (level ${heard.top.toFixed(3)}, after ${heard.first?.toFixed(2)} s of audio, ${heard.wall?.toFixed(2)} s by the wall)`,
    heard.first !== null && heard.first < 1,
  );
/* a car due in 0.6 s must be silent until then: this once came out as a thump */
const early = await p.evaluate(async () => {
  const c = new OfflineAudioContext(2, 88200, 44100),
    s = new window.soundscape.constructor(c);
  s.car(0.6, 1);
  const o = (await c.startRendering()).getChannelData(0),
    top = (a, b) => o.slice(a * 44100, b * 44100).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  return [top(0, 0.55), top(1.2, 2)];
});
ok(
  `a sound waits for its time (${early.map(v => v.toFixed(4)).join(' then ')})`,
  early[0] < 1e-3 && early[1] > early[0],
);
await p.keyboard.press('m');
await p.waitForTimeout(200);
ok('M turns it off', await p.evaluate(() => window.soundscape.ctx.state === 'suspended'));
await p.setViewportSize({ width: 390, height: 844 });
await p.waitForTimeout(500);
ok('nothing wider than a phone', await p.evaluate(() => document.documentElement.scrollWidth <= 390));
await p.screenshot({ path: out + '/phone.jpg', type: 'jpeg', quality: 88 });
await p.locator('#back').click();
await p.waitForTimeout(1500);
ok('New square returns to the map', await p.locator('#pick').isVisible());
await p.screenshot({ path: out + '/phone-pick.jpg', type: 'jpeg', quality: 88 });
/* a build that fails says why, and gives the map back */
const image = await p.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 1000;
    return c.toDataURL('image/jpeg').split(',')[1];
  }),
  told = [
    { log: '  0.4s  map read' },
    /* a survey that stops half way, and a place without a tree: the drawing has to go on */
    { step: { part: 'laser', t: 1, note: '1 million points so far', done: false, image } },
    { step: { part: 'laser', t: 2, note: "didn't load this time", done: true, none: true } },
    { step: { part: 'trees', t: 3, note: 'none here', done: true, trees: '' } },
    { step: { part: 'buildings', t: 4, note: 'none here', done: true, rings: [] } },
    { error: 'no aerial photo of this place' },
  ];
await p.route('**/build', r => r.fulfill({ body: told.map(m => JSON.stringify(m) + '\n').join('') }));
await p.locator('#go').click();
await p.locator('#work button').waitFor();
/* each layer waits its turn */
await p.waitForTimeout(4500);
ok(
  'a lost survey and a place without trees are told, and the drawing goes on',
  (await work()).rows.slice(3).every(([, s]) => /didn't load|none here/.test(s)),
);
ok(
  'a failed build says why',
  (await p.locator('.notes').textContent()).includes('no aerial photo') &&
    (await work()).clock.endsWith('stopped'),
);
ok('the build fits a phone', await p.evaluate(() => document.documentElement.scrollWidth <= 390));
await p.screenshot({ path: out + '/phone-failed.jpg', type: 'jpeg', quality: 88 });
await p.locator('#work button').click();
ok(
  'and gives the map back',
  (await p.locator('#ask').isVisible()) && !(await p.locator('.sq canvas').count()),
);
await b.close();
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
