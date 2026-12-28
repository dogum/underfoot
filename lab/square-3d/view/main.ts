import type { Mode } from './eye';
import { listen } from './listen';
import { pick } from './pick';
import { show } from './world';
import type { World } from './world';

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!,
  n = (v: number) => v.toLocaleString('en'),
  HOW: Record<Mode, string> = {
    orbit: '',
    fly: '',
    walk: 'Drag to look · W A S D to walk · Shift to run · Esc to leave',
  };

async function open(data: ArrayBuffer, back: boolean, ready?: () => Promise<void>) {
  const w = await show($<HTMLCanvasElement>('#c'), data),
    m = w.meta;
  (window as unknown as { world: World }).world = w;
  document.title = m.name + ' · Square to 3D';
  $('#title').textContent = m.name;
  $('#facts').textContent =
    `${(m.size / 1000).toFixed(1)} × ${(m.size / 1000).toFixed(1)} km · ${n(m.counts.trees)} trees, tallest ${Math.round(m.tallest)} m · ` +
    `${n(m.counts.buildings)} buildings · ${n(Math.round(m.relief))} m of relief`;
  $('#credits').textContent = m.credits.join('\n') + (m.photo.date ? `\nPhoto taken ${m.photo.date}` : '');
  const hour = $<HTMLInputElement>('#hour'),
    put = (v: number) => {
      w.hour(v);
      hour.value = String(v);
      $('#hourv').textContent = `${Math.floor(v)}:${String(Math.floor((v % 1) * 60)).padStart(2, '0')}`;
    };
  let due = 0;
  hour.oninput = () => {
    cancelAnimationFrame(due);
    due = requestAnimationFrame(() => put(+hour.value));
  };
  put(w.photoHour);
  w.eye.onMode = mode => {
    $('#tour').classList.toggle('on', mode === 'fly');
    $('#walk').classList.toggle('on', mode === 'walk');
    $('#how').textContent = HOW[mode];
  };
  $('#tour').onclick = () => w.eye.set(w.eye.mode === 'fly' ? 'orbit' : 'fly');
  $('#walk').onclick = () => w.eye.set(w.eye.mode === 'walk' ? 'orbit' : 'walk');
  $('#home').onclick = () => w.eye.home();
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-layer]'))
    b.onclick = () => {
      const on = b.getAttribute('aria-pressed') !== 'true';
      b.setAttribute('aria-pressed', String(on));
      w.layer(b.dataset.layer as 'trees', on);
    };
  listen(w, $<HTMLButtonElement>('#sound'));
  $('#back').hidden = !back;
  $('#back').onclick = () => (location.href = location.pathname);
  if (ready) {
    const go = w.eye.arrive(Math.min(1, innerWidth / innerHeight));
    w.frame();
    await ready();
    await $('#pick').animate([{ opacity: 1 }, { opacity: 0 }], { duration: 700, fill: 'forwards' }).finished;
    $('#pick').hidden = true;
    go();
  }
  $('#hud').hidden = false;
  $('#wait').hidden = true;
}
const get = (slug: string) =>
  fetch('/scenes/' + encodeURIComponent(slug) + '.glb').then(r =>
    r.ok ? r.arrayBuffer() : Promise.reject(new Error('no scene called ' + slug)),
  );

const said = (e: unknown) => {
  $('#wait').hidden = false;
  $('#wait').innerHTML = '<p></p>';
  $('#wait p').textContent = 'This scene did not open: ' + (e as Error).message;
};
/* a scene inside the page, one named in the address, or the map to pick one from */
const inside = document.getElementById('scene-data'),
  named = new URLSearchParams(location.search).get('scene');
if (inside)
  fetch('data:application/octet-stream;base64,' + inside.textContent!.trim())
    .then(r => r.arrayBuffer())
    .then(b => open(b, false))
    .catch(said);
else if (named)
  get(named)
    .then(b => open(b, true))
    .catch(said);
else {
  $('#wait').hidden = true;
  $('#pick').hidden = false;
  pick(async (slug, ready) => {
    await open(await get(slug), true, ready);
    history.pushState(null, '', '?scene=' + encodeURIComponent(slug));
    addEventListener('popstate', () => location.reload());
  });
}
