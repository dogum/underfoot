/** The map the square is picked from: USGS's topographic map or its photo, both public domain. */
import { merc } from '../../../src/core/geo';
import { nomSearch } from '../../../src/data/nominatim';

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!,
  TILE = (base: string, z: number, x: number, y: number) =>
    `https://basemap.nationalmap.gov/arcgis/rest/services/${base}/MapServer/tile/${z}/${y}/${x}`;

export function pick() {
  const map = $('#map'),
    sq = document.createElement('div'),
    at = document.createElement('div'),
    km = $<HTMLInputElement>('#km'),
    seen = new Map<string, HTMLImageElement>();
  sq.className = 'sq';
  at.className = 'at';
  at.textContent = 'Map: USGS The National Map · Search: © OpenStreetMap';
  let base = 'USGSTopo',
    z = 13,
    lat = 37.747,
    lon = -119.592;
  const draw = () => {
      const W = map.clientWidth,
        H = map.clientHeight,
        /* the card covers the left on a wide screen, so the square sits in what's left */
        cx = W > 700 ? (W + 340) / 2 : W / 2,
        cy = W > 700 ? H / 2 : H * 0.7,
        X = merc.x(lon, z) * 256 - cx,
        Y = merc.y(lat, z) * 256 - cy,
        want = new Set<string>();
      for (let x = Math.floor(X / 256); x <= Math.floor((X + W) / 256); x++)
        for (let y = Math.floor(Y / 256); y <= Math.floor((Y + H) / 256); y++) {
          const k = `${base}/${z}/${x}/${y}`;
          want.add(k);
          let im = seen.get(k);
          if (!im) {
            im = new Image();
            im.draggable = false;
            im.alt = '';
            im.src = TILE(base, z, x, y);
            seen.set(k, im);
            map.prepend(im);
          }
          im.style.transform = `translate(${Math.round(x * 256 - X)}px, ${Math.round(y * 256 - Y)}px)`;
        }
      for (const [k, im] of seen)
        if (!want.has(k)) {
          im.remove();
          seen.delete(k);
        }
      const px = (+km.value * 1000) / merc.mpp(lat, z);
      sq.style.cssText = `width:${px}px;height:${px}px;left:${cx - px / 2}px;top:${cy - px / 2}px`;
    },
    move = (dx: number, dy: number) => {
      lon = merc.lon(merc.x(lon, z) - dx / 256, z);
      lat = merc.lat(merc.y(lat, z) - dy / 256, z);
      draw();
    };
  map.append(sq, at);
  let hold: { x: number; y: number } | null = null;
  map.onpointerdown = e => {
    hold = { x: e.clientX, y: e.clientY };
    map.setPointerCapture(e.pointerId);
  };
  map.onpointermove = e => {
    if (!hold) return;
    move(e.clientX - hold.x, e.clientY - hold.y);
    hold = { x: e.clientX, y: e.clientY };
  };
  map.onpointerup = () => (hold = null);
  let spun = 0;
  map.addEventListener(
    'wheel',
    e => {
      e.preventDefault();
      spun += e.deltaY;
      if (Math.abs(spun) < 60) return;
      z = Math.min(16, Math.max(5, z - Math.sign(spun)));
      spun = 0;
      draw();
    },
    { passive: false },
  );
  km.oninput = () => {
    $('#kmv').textContent = (+km.value).toFixed(1) + ' km';
    draw();
  };
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-base]'))
    b.onclick = () => {
      base = b.dataset.base!;
      for (const o of document.querySelectorAll('[data-base]'))
        o.setAttribute('aria-pressed', String(o === b));
      draw();
    };
  const find = $<HTMLInputElement>('#find'),
    found = $('#found'),
    go = (a: number, o: number, name = '') => {
      lat = a;
      lon = o;
      z = 14;
      if (name) $<HTMLInputElement>('#name').value = name.slice(0, 60);
      found.replaceChildren();
      draw();
    };
  find.onkeydown = async e => {
    if (e.key !== 'Enter' || !find.value.trim()) return;
    const ll = find.value.match(/^\s*(-?\d+(?:\.\d+)?)[\s,]+(-?\d+(?:\.\d+)?)\s*$/);
    if (ll) return go(+ll[1], +ll[2]);
    found.textContent = 'Searching…';
    const hits = await nomSearch(find.value.trim()).catch(() => null);
    found.replaceChildren();
    if (!hits?.length) found.textContent = hits ? 'Nothing found' : 'Search is not answering';
    for (const h of (hits ?? []).slice(0, 4)) {
      const b = document.createElement('button');
      b.textContent = b.title = h.display_name;
      b.onclick = () => go(+h.lat, +h.lon, h.name || h.display_name.split(',')[0]);
      found.append(b);
    }
  };
  addEventListener('resize', draw);
  draw();
  void list();
  $('#go').onclick = async () => {
    const start = $<HTMLButtonElement>('#go'),
      log = $('#log');
    start.disabled = true;
    start.textContent = 'Building…';
    log.textContent = '';
    try {
      const r = await fetch('/build', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            lat,
            lon,
            km: +km.value,
            name: $<HTMLInputElement>('#name').value.trim() || undefined,
          }),
        }),
        rd = r.body!.pipeThrough(new TextDecoderStream()).getReader();
      let rest = '';
      for (;;) {
        const { value, done } = await rd.read();
        if (done) break;
        rest += value;
        const lines = rest.split('\n');
        rest = lines.pop()!;
        for (const l of lines) {
          const m = JSON.parse(l) as { log?: string; done?: string; error?: string };
          if (m.log) log.textContent += m.log + '\n';
          if (m.error) throw new Error(m.error);
          if (m.done) return void (location.search = '?scene=' + encodeURIComponent(m.done));
        }
      }
    } catch (e) {
      log.textContent += 'Stopped: ' + (e as Error).message + '\n';
    }
    start.disabled = false;
    start.textContent = 'Build it in 3D';
  };
}
async function list() {
  const made = (await fetch('/scenes')
    .then(r => r.json())
    .catch(() => [])) as { slug: string; name: string; size: number }[];
  for (const s of made) {
    const b = document.createElement('button');
    b.textContent = `${s.name} · ${(s.size / 1000).toFixed(1)} km`;
    b.onclick = () => (location.search = '?scene=' + encodeURIComponent(s.slug));
    $('#made').append(b);
  }
}
