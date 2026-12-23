#!/usr/bin/env node
/** Drives the page as a person would: picks a square on the map, builds it, then uses every control. */
import { chromium } from 'playwright';
const out = process.argv[2] ?? 'lab/square-3d/out/shots',
  b = await chromium.launch({
    channel: 'chromium',
    args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
  }),
  p = await b.newPage({ viewport: { width: 1280, height: 760 } });
let bad = 0;
const ok = (what, v) => (console.log((v ? 'ok   ' : 'FAIL ') + what), v || bad++);
p.on('pageerror', e => ok('page error: ' + e.message, false));
p.on('console', m => m.type() === 'error' && ok('console: ' + m.text().slice(0, 200), false));
await p.goto('http://127.0.0.1:8790/');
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
await p.waitForTimeout(1500);
ok('progress shown while it builds', (await p.locator('#log').textContent()).length > 10);
const t = Date.now();
await p.waitForFunction(() => window.world, null, { timeout: 90000 });
ok(
  `scene opens by itself (${((Date.now() - t) / 1000).toFixed(0)} s)`,
  (await p.locator('#title').textContent()) === 'Picked by hand',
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
const heard = await p.evaluate(async () => {
  const s = window.soundscape,
    a = s.ctx.createAnalyser(),
    d = new Float32Array(2048);
  s.out.connect(a);
  let top = 0;
  for (let i = 0; i < 20; i++) {
    await new Promise(r => setTimeout(r, 50));
    a.getFloatTimeDomainData(d);
    top = Math.max(top, Math.hypot(...d) / Math.sqrt(d.length));
  }
  return top;
});
ok(`Sound button makes sound (level ${heard.toFixed(3)})`, heard > 0.002);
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
await b.close();
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
