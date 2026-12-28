#!/usr/bin/env node
/**
 * USGS lidar tiles fetched by hand, for places the AWS archive doesn't have:
 *
 *   node lab/square-3d/tile.mjs <file.laz> ...
 *
 * Each becomes a height picture in lab/square-3d/.cache/lidar that every
 * square touching it will use. The .laz isn't needed after that.
 */
import { join } from 'node:path';
import { keepTile } from './dist/node/scene.mjs';

const files = process.argv.slice(2);
if (!files.length) {
  console.error('usage: tile.mjs <file.laz> ...');
  process.exit(2);
}
for (const f of files) console.log(await keepTile(f, join(import.meta.dirname, '.cache', 'lidar')));
