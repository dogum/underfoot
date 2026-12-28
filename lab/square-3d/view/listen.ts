/** The Sound button: off until it's pressed, quiet again when the page is out of sight. */
import { Vector3 } from 'three';
import { Sound } from './sound';
import type { World } from './world';

export function listen(w: World, button: HTMLButtonElement) {
  let s: Sound | null = null,
    on = false,
    due = 0,
    walked = 0;
  const look = new Vector3(),
    last = new Vector3().copy(w.eye.cam.position);
  const set = async (v: boolean) => {
    on = v;
    button.setAttribute('aria-pressed', String(v));
    button.classList.toggle('on', v);
    if (v) {
      s ??= new Sound(new AudioContext());
      await (s.ctx as AudioContext).resume();
    } else await (s?.ctx as AudioContext | undefined)?.suspend();
    (window as unknown as { soundscape: Sound | null }).soundscape = s;
  };
  button.onclick = () => void set(!on);
  addEventListener('keydown', e => {
    if (e.key.toLowerCase() === 'm' && !e.metaKey && !e.ctrlKey && !(e.target instanceof HTMLInputElement))
      void set(!on);
  });
  document.addEventListener('visibilitychange', () => {
    if (on && s) void (s.ctx as AudioContext)[document.hidden ? 'suspend' : 'resume']();
  });
  w.tick = dt => {
    if (!on || !s || s.ctx.state !== 'running') return;
    const p = w.eye.cam.position;
    /* a stride is about 75 cm walking; a jump from one place to another isn't one */
    const gone = Math.hypot(p.x - last.x, p.z - last.z);
    if (w.eye.mode === 'walk' && gone < 2) walked += gone;
    last.copy(p);
    if (walked > 0.78) {
      walked = 0;
      s.foot(w.ears().step(p.x, p.z));
    }
    if ((due -= dt) > 0) return;
    due = 0.2;
    const above = Math.max(0, p.y - w.height(p.x, p.z));
    s.tell(
      s.ctx.currentTime,
      w.ears().around(p.x, p.z, above, w.now()),
      w.eye.cam.getWorldDirection(look),
      p,
    );
  };
}
