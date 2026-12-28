#!/usr/bin/env node
/**
 * A square of the map as a 3D scene.
 *
 *   node lab/square-3d/scene.mjs --at 37.747,-119.592 --km 3 --name "Yosemite Valley"
 *
 * Writes lab/square-3d/out/<name>.glb, for any 3D program, and <name>.json,
 * what's in it. With --page it also writes <name>.html, the scene and its
 * viewer in one file that opens with a double click.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { makeScene, slug as slugOf } from './dist/node/scene.mjs';

const here = import.meta.dirname,
  { values: o } = parseArgs({
    options: {
      at: { type: 'string' },
      km: { type: 'string', default: '2' },
      name: { type: 'string' },
      out: { type: 'string', default: join(here, 'out') },
      'no-far': { type: 'boolean', default: false },
      'cache-mb': { type: 'string', default: '3000' },
      page: { type: 'boolean', default: false },
      quiet: { type: 'boolean', default: false },
    },
  }),
  [lat, lon] = (o.at ?? '').split(',').map(Number),
  km = +o.km;
if (!Number.isFinite(lat) || !Number.isFinite(lon) || !(km >= 0.3 && km <= 5)) {
  console.error(
    'usage: scene.mjs --at <lat>,<lon> --km <0.3 to 5> [--name <text>] [--out <folder>] [--no-far] [--page] [--cache-mb <limit>]',
  );
  process.exit(2);
}
const { glb, meta } = await makeScene({
    lat,
    lon,
    size: km * 1000,
    name: o.name,
    far: !o['no-far'],
    cacheDir: join(here, '.cache'),
    cacheMB: +o['cache-mb'],
    /* a server that started this shows each layer as it comes */
    step: process.send ? s => process.send({ step: s }) : undefined,
    log: o.quiet ? undefined : s => console.error(s),
  }),
  slug = slugOf(meta);
mkdirSync(o.out, { recursive: true });
const file = join(o.out, slug + '.glb');
writeFileSync(file, glb);
writeFileSync(join(o.out, slug + '.json'), JSON.stringify(meta, null, 2));
if (o.page) {
  const html = readFileSync(join(here, 'dist/view/index.html'), 'utf8');
  writeFileSync(
    join(o.out, slug + '.html'),
    html.replace(
      '<body>',
      () => `<body><script id="scene-data" type="text/plain">${Buffer.from(glb).toString('base64')}</script>`,
    ),
  );
}
console.log(
  JSON.stringify({ file, ...(o.page ? { page: join(o.out, slug + '.html') } : {}), ...meta }, null, 2),
);
