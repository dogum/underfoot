/** The build as it happens: a clock, a row for each source, and the square filling in with what each one found. */
import { FULL, PX } from '../src/steps';
import type { Part, Step } from '../src/steps';

const ROWS: [Part, string][] = [
    ['map', 'Roads and buildings'],
    ['photo', 'Aerial photo'],
    ['ground', 'Shape of the ground'],
    ['laser', 'Laser survey'],
    ['trees', 'Trees'],
    ['buildings', 'Buildings'],
  ],
  /* each layer gets this long on its own before the next covers it, and this long to sweep in, ms */
  TURN = 1200,
  SWEEP = 1100;
interface Shown {
  part: Part;
  step: Step;
  from: number;
  image?: ImageBitmap;
  /** what's drawn a piece at a time, from the middle out, and how much of it is */
  layer?: CanvasRenderingContext2D;
  bits?: ((c: CanvasRenderingContext2D) => void)[];
  drawn: number;
}
const ease = (v: number) => ((v = Math.min(1, Math.max(0, v))), v * v * (3 - 2 * v)),
  sheet = () => {
    const c = document.createElement('canvas');
    c.width = c.height = PX;
    return c.getContext('2d')!;
  },
  bytes = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

/** what the log says went wrong but didn't stop the build, for the person watching; null for the rest */
export function trouble(line: string): string | null {
  const far = line.match(/country out to (\d+ km) missing/);
  if (far) return `The country out to ${far[1]} didn't load, so it will look coarser there.`;
  if (/trees past the edge missing/.test(line)) return "Trees outside the square didn't load.";
  return null;
}

export class Progress {
  private c: CanvasRenderingContext2D;
  private canvas = document.createElement('canvas');
  private began = performance.now();
  private shown: Shown[] = [];
  private lines = sheet();
  private live = 0;
  private over = false;
  /** the scene is made; what's left is only drawing */
  private built = false;
  private stuck = false;
  /** steps are handled in order, though their pictures take time to unpack */
  private last: Promise<void> = Promise.resolve();
  private rows: Map<Part, HTMLLIElement>;
  /** build seconds that pass in one real second; only a film changes it */
  private rate = (window as { filmRate?: number }).filmRate ?? 1;

  constructor(
    private card: HTMLElement,
    private square: HTMLElement,
    name: string,
    where: string,
    /** side of the square, for things drawn at their real size */
    private metres: number,
  ) {
    this.canvas.width = this.canvas.height = PX;
    this.c = this.canvas.getContext('2d')!;
    square.append(this.canvas);
    this.at('h1').textContent = name;
    this.at('.where').textContent = where;
    this.at('.notes').replaceChildren();
    this.at('pre').textContent = '';
    this.at('button').hidden = true;
    this.rows = new Map(
      ROWS.map(([part, label]) => {
        const li = document.createElement('li'),
          b = document.createElement('b'),
          em = document.createElement('em');
        b.textContent = label;
        li.append(b, em);
        return [part, li];
      }),
    );
    this.at('ol').replaceChildren(...this.rows.values());
    card.hidden = false;
    const tick = () => {
      this.draw(performance.now());
      this.live = requestAnimationFrame(tick);
    };
    tick();
  }
  private at = (s: string) => this.card.querySelector<HTMLElement>(s)!;

  log(line: string) {
    this.at('pre').textContent += line + '\n';
    const t = trouble(line);
    if (t) this.say(t);
  }
  private say(text: string) {
    const p = document.createElement('p');
    p.textContent = text;
    this.at('.notes').append(p);
  }
  take(step: Step) {
    this.last = this.last.then(() => this.add(step)).catch(() => {});
  }
  private async add(step: Step) {
    const image = step.image
        ? await createImageBitmap(new Blob([bytes(step.image)], { type: 'image/jpeg' }))
        : undefined,
      old = this.shown.find(s => s.part === step.part);
    /* more of the same survey takes the place of what there was */
    if (old) {
      /* a survey that failed half way takes its picture with it */
      if (image || step.none) {
        old.image?.close();
        old.image = image;
      }
      old.step = step;
      return;
    }
    const now = performance.now(),
      s: Shown = {
        part: step.part,
        step,
        image,
        drawn: 0,
        from: Math.max(now, (this.shown.at(-1)?.from ?? -Infinity) + TURN),
      };
    if (step.part === 'map') this.trace(step);
    if (step.trees !== undefined) this.plant(s, bytes(step.trees));
    if (step.rings) this.raise(s, step.rings);
    this.shown.push(s);
  }
  private trace(s: Step) {
    const c = this.lines,
      k = PX / FULL,
      path = (at: number[]) => {
        for (let i = 0; i < at.length; i += 2) c[i ? 'lineTo' : 'moveTo'](at[i] * k, at[i + 1] * k);
      };
    c.lineJoin = c.lineCap = 'round';
    c.fillStyle = c.strokeStyle = '#4f9fd0';
    for (const w of s.water ?? []) {
      c.beginPath();
      w.forEach(path);
      c.fill('evenodd');
    }
    const m = PX / this.metres;
    for (const kind of ['stream', 'path', 'road'] as const) {
      c.strokeStyle = { stream: '#4f9fd0', path: '#e9c58a', road: '#ffffff' }[kind];
      for (const l of s.lines ?? [])
        if (l.kind === kind) {
          c.lineWidth = Math.max(kind === 'road' ? 1.8 : 1.1, l.width * m);
          c.beginPath();
          path(l.at);
          c.stroke();
        }
    }
  }
  private plant(s: Shown, b: Uint8Array) {
    const k = PX / FULL,
      m = PX / this.metres,
      all = Array.from({ length: b.length / 5 }, (_, i) => {
        const x = (b[i * 5] | (b[i * 5 + 1] << 8)) * k,
          y = (b[i * 5 + 2] | (b[i * 5 + 3] << 8)) * k,
          h = (b[i * 5 + 4] & 127) / 127;
        return {
          x,
          y,
          r: Math.max(1.1, (1.2 + h * 4.2) * m * 1.3),
          leaf: b[i * 5 + 4] > 127,
          d: Math.hypot(x - PX / 2, y - PX / 2) + ((i * 7919) % 90),
        };
      }).sort((p, q) => p.d - q.d);
    s.layer = sheet();
    s.bits = all.map(t => c => {
      c.fillStyle = 'rgb(0 0 0 / 0.35)';
      c.beginPath();
      c.arc(t.x + t.r * 0.6, t.y + t.r * 0.5, t.r, 0, 7);
      c.fill();
      c.fillStyle = t.leaf ? '#6f8f45' : '#2f5236';
      c.beginPath();
      c.arc(t.x, t.y, t.r, 0, 7);
      c.fill();
    });
  }
  private raise(s: Shown, rings: number[][]) {
    const k = PX / FULL;
    s.layer = sheet();
    s.layer.fillStyle = '#f0a92e';
    s.layer.strokeStyle = 'rgb(40 24 0 / 0.55)';
    s.layer.lineWidth = 0.7;
    s.bits = rings
      .map(r => ({ r, d: Math.hypot(r[0] - FULL / 2, r[1] - FULL / 2) }))
      .sort((p, q) => p.d - q.d)
      .map(({ r }) => c => {
        c.beginPath();
        for (let i = 0; i < r.length; i += 2) c[i ? 'lineTo' : 'moveTo'](r[i] * k, r[i + 1] * k);
        c.closePath();
        c.fill();
        c.stroke();
      });
  }

  private sweep(p: number, paint: () => void) {
    const c = this.c,
      y = PX * p;
    c.save();
    c.beginPath();
    c.rect(0, 0, PX, y);
    c.clip();
    paint();
    c.restore();
    if (p >= 1) return;
    const g = c.createLinearGradient(0, y - 70, 0, y);
    g.addColorStop(0, 'rgb(240 169 46 / 0)');
    g.addColorStop(1, 'rgb(240 169 46 / 0.3)');
    c.fillStyle = g;
    c.fillRect(0, y - 70, PX, 70);
    c.fillStyle = '#f0a92e';
    c.fillRect(0, y - 2, PX, 4);
  }
  private picture = (part: Part) => this.shown.find(s => s.part === part)?.image;
  private draw(now: number) {
    const c = this.c,
      age = now - this.began;
    c.globalAlpha = 1;
    c.clearRect(0, 0, PX, PX);
    c.fillStyle = `rgb(12 16 15 / ${0.72 * ease(age / 400)})`;
    c.fillRect(0, 0, PX, PX);
    let line = 'reading';
    for (const s of this.shown) {
      const p = ease((now - s.from) / SWEEP);
      if (now < s.from) continue;
      if (s.part === 'map') this.sweep(p, () => c.drawImage(this.lines.canvas, 0, 0));
      else if (s.image)
        this.sweep(p, () => {
          c.drawImage(s.image!, 0, 0);
          if (s.part !== 'photo') return;
          c.globalAlpha = 0.7;
          c.drawImage(this.lines.canvas, 0, 0);
          c.globalAlpha = 1;
        });
      else if (s.bits) {
        if (s.part === 'trees') this.land(ease((now - s.from) / 600));
        /* slow at first, so the first few can be seen arriving */
        const want = Math.floor(
          s.bits.length * Math.min(1, Math.max(0, (now - s.from - 200) / (SWEEP + 500))) ** 1.6,
        );
        for (; s.drawn < want; s.drawn++) s.bits[s.drawn](s.layer!);
        c.globalAlpha = s.part === 'buildings' ? 0.92 : 1;
        c.drawImage(s.layer!.canvas, 0, 0);
        c.globalAlpha = 1;
        if (s.part === 'buildings') this.ring(s, now);
      }
      if (s.part === 'buildings') line = 'putting it together';
    }
    if (this.over) line = 'done';
    if (this.stuck) line = 'stopped';
    this.tell(now, line);
  }
  /** the photo with the ground's own light and shade in it */
  private land(p: number) {
    const c = this.c,
      photo = this.picture('photo'),
      ground = this.picture('ground');
    if (!photo) return;
    c.globalAlpha = p;
    c.drawImage(photo, 0, 0);
    if (ground) {
      c.globalCompositeOperation = 'soft-light';
      c.globalAlpha = 0.7 * p;
      c.drawImage(ground, 0, 0);
      c.globalCompositeOperation = 'source-over';
    }
    c.globalAlpha = 1;
  }
  /** a few buildings in a big square are easy to miss */
  private ring(s: Shown, now: number) {
    const q = (now - s.from) / 1300,
      all = s.step.rings!;
    if (q >= 1 || all.length > 40) return;
    this.c.strokeStyle = `rgb(240 169 46 / ${1 - q})`;
    this.c.lineWidth = 3;
    for (const r of all) {
      this.c.beginPath();
      this.c.arc((r[0] / FULL) * PX, (r[1] / FULL) * PX, 8 + 40 * q, 0, 7);
      this.c.stroke();
    }
  }
  private put(e: HTMLElement, text: string) {
    if (e.textContent !== text) e.textContent = text;
  }
  private final = 0;
  private tell(now: number, line: string) {
    const live = !this.over && !this.stuck;
    if (live && !this.built) this.final = ((now - this.began) / 1000) * this.rate;
    const v = Math.floor(this.final);
    this.put(this.at('.clock b'), `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`);
    this.put(this.at('.clock span'), line);
    let before = true;
    for (const [part, li] of this.rows) {
      const s = this.shown.find(q => q.part === part && now >= q.from),
        counting = s?.part === 'trees' && s.drawn < s.bits!.length,
        /* the first three are asked for together; the rest need them */
        on = !s && live && (before || part === 'photo' || part === 'ground');
      li.className = s ? (s.step.none ? 'none' : s.step.done && !counting ? 'ok' : 'on') : on ? 'on' : '';
      this.put(
        li.querySelector('em')!,
        s
          ? counting
            ? s!.drawn.toLocaleString('en') + ' so far'
            : s.step.note
          : on
            ? ({ trees: 'finding crowns', buildings: 'finding roofs' }[part as string] ?? 'reading')
            : 'waiting',
      );
      before &&= !!s?.step.done;
    }
  }
  /** once the last layer has had its turn */
  async finish() {
    this.built = true;
    await this.last;
    const s = this.shown.at(-1),
      left = s ? s.from + SWEEP + 700 - performance.now() : 0;
    if (left > 0) await new Promise(r => setTimeout(r, left));
    this.over = true;
  }
  /** the build failed: say so, and offer the way back */
  fail(text: string, back: () => void) {
    this.stuck = true;
    this.say(`Stopped: ${text}`);
    const b = this.at('button');
    b.hidden = false;
    b.onclick = () => {
      this.end();
      back();
    };
  }
  end() {
    cancelAnimationFrame(this.live);
    this.canvas.remove();
    this.card.hidden = true;
  }
}
