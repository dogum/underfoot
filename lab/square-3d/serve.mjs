#!/usr/bin/env node
/** The map to pick a square from, and the scenes made so far: http://127.0.0.1:8790 */
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { join } from 'node:path';

const here = import.meta.dirname,
  out = join(here, 'out'),
  port = +(process.env.PORT ?? 8790);
mkdirSync(out, { recursive: true });
let busy = false;
createServer((q, r) => {
  const u = new URL(q.url, 'http://x');
  const send = (code, type, body) =>
    r.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }).end(body);
  if (u.pathname === '/')
    return send(200, 'text/html; charset=utf-8', readFileSync(join(here, 'dist/view/index.html')));
  if (u.pathname === '/scenes')
    return send(
      200,
      'application/json',
      JSON.stringify(
        readdirSync(out)
          .filter(f => f.endsWith('.json'))
          .map(f => ({ slug: f.slice(0, -5), ...JSON.parse(readFileSync(join(out, f), 'utf8')) })),
      ),
    );
  const m = u.pathname.match(/^\/scenes\/([\w.-]+)\.glb$/);
  if (m && existsSync(join(out, m[1] + '.glb')))
    return send(200, 'model/gltf-binary', readFileSync(join(out, m[1] + '.glb')));
  /* only this page may ask for a build */
  if (u.pathname === '/build' && q.method === 'POST' && q.headers.origin === `http://${q.headers.host}`) {
    let body = '';
    q.on('data', d => (body += d));
    q.on('end', () => {
      r.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' });
      const say = o => r.write(JSON.stringify(o) + '\n');
      if (busy) return (say({ error: 'another square is being built' }), r.end());
      let a;
      try {
        a = JSON.parse(body);
      } catch {
        return (say({ error: 'unreadable request' }), r.end());
      }
      busy = true;
      const c = spawn(
        process.execPath,
        [
          '--max-old-space-size=8192',
          join(here, 'scene.mjs'),
          `--at=${+a.lat},${+a.lon}`,
          `--km=${+a.km}`,
          ...(a.name ? [`--name=${String(a.name).slice(0, 60)}`] : []),
        ],
        { stdio: ['ignore', 'pipe', 'pipe', 'ipc'] },
      );
      c.on('message', say);
      let done = '',
        err = '';
      c.stdout.on('data', d => (done += d));
      c.stderr.on('data', d => {
        err = String(d);
        for (const l of err.split('\n')) if (l.trim()) say({ log: l });
      });
      c.on('close', code => {
        busy = false;
        say(
          code === 0
            ? { done: JSON.parse(done).file.split('/').pop().slice(0, -4) }
            : { error: err.trim().split('\n')[0] || 'the build stopped' },
        );
        r.end();
      });
    });
    return;
  }
  send(404, 'text/plain', 'not here');
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}`));
