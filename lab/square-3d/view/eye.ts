/** Moving around: orbit from above, fly a slow circle, or stand on the ground and walk. */
import { MathUtils, PerspectiveCamera, Spherical, Vector3 } from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';

/** for people who asked their computer for less movement */
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export type Mode = 'orbit' | 'fly' | 'walk';
export class Eye {
  readonly cam: PerspectiveCamera;
  readonly orbit: MapControls;
  mode: Mode = 'orbit';
  private keys = new Set<string>();
  private yaw = 0;
  private pitch = 0;
  private t = 0;
  /** on the way from straight above to the overview */
  private glide: { t: number; from: Spherical; to: Spherical; a: Vector3; b: Vector3 } | null = null;
  private drag: { x: number; y: number } | null = null;
  onMode: (m: Mode) => void = () => {};
  /** where a step from one place to another really ends, with trunks and walls in the way */
  path: (x: number, z: number, fromX: number, fromZ: number) => [number, number] = (x, z) => [x, z];
  /** the best place to stand near a point */
  spot: (x: number, z: number) => [number, number] = (x, z) => [x, z];
  constructor(
    el: HTMLElement,
    private size: number,
    private ground: (x: number, z: number) => number,
    private wide: (x: number, z: number) => number,
  ) {
    this.cam = new PerspectiveCamera(50, 1, 1, 90000);
    this.orbit = new MapControls(this.cam, el);
    Object.assign(this.orbit, {
      enableDamping: true,
      dampingFactor: 0.08,
      maxPolarAngle: 1.5,
      minDistance: 12,
      maxDistance: size * 3,
      zoomToCursor: true,
    });
    for (const k of ['pointerdown', 'wheel'] as const)
      el.addEventListener(k, () => (this.glide = null), { passive: true });
    addEventListener('keydown', e => {
      this.glide = null;
      if ((e.target as HTMLElement).tagName === 'INPUT' && (e.target as HTMLInputElement).type === 'text')
        return;
      this.keys.add(e.code);
      if (e.code === 'KeyG') this.set(this.mode === 'walk' ? 'orbit' : 'walk');
      if (e.code === 'KeyT') this.set(this.mode === 'fly' ? 'orbit' : 'fly');
      if (e.code === 'KeyH') this.home();
      if (e.code === 'Escape' && this.mode !== 'orbit') this.set('orbit');
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    el.addEventListener('pointerdown', e => {
      if (this.mode === 'fly') this.set('orbit');
      if (this.mode === 'walk') this.drag = { x: e.clientX, y: e.clientY };
    });
    addEventListener('pointerup', () => (this.drag = null));
    addEventListener('pointermove', e => {
      if (!this.drag) return;
      this.yaw += (e.clientX - this.drag.x) * 0.0032;
      this.pitch = MathUtils.clamp(this.pitch + (e.clientY - this.drag.y) * 0.0032, -1.3, 1.3);
      this.drag = { x: e.clientX, y: e.clientY };
    });
    this.home();
  }
  /** the overview: of the places around the edge, the one that sees most of the square with the most relief behind it */
  home() {
    const s = this.size,
      mid = this.ground(0, 0),
      at = (x: number, z: number) =>
        Math.max(Math.abs(x), Math.abs(z)) < s / 2 ? this.ground(x, z) : this.wide(x, z);
    let best = { v: -Infinity, x: 0, y: mid + s * 0.4, z: s * 0.5 };
    for (let i = 0; i < 48; i++) {
      const a = (i / 24) * Math.PI * 2,
        D = s * (i < 24 ? 0.47 : 0.62),
        x = Math.sin(a) * D,
        z = Math.cos(a) * D,
        y = Math.max(mid + s * 0.22, at(x, z) + s * 0.07);
      let seen = 0,
        back = 0;
      for (let r = 0; r < 12; r++)
        for (let c = 0; c < 12; c++) {
          const px = ((c + 0.5) / 12 - 0.5) * s,
            pz = ((r + 0.5) / 12 - 0.5) * s,
            py = at(px, pz) + 15,
            ax = px - x,
            az = pz - z,
            far = Math.hypot(ax, az);
          /* outside the picture's width */
          if ((-ax * x - az * z) / (far * D) < 0.75) continue;
          let clear = true;
          for (let q = 0.06; q < 0.97 && clear; q += 0.06)
            clear = y + (py - y) * q > at(x + ax * q, z + az * q);
          if (clear) seen++;
        }
      for (let q = 0.3; q <= 2; q += 0.2) back = Math.max(back, at((-x / D) * s * q, (-z / D) * s * q) - mid);
      const v = seen / 144 + Math.min(1, back / (s * 0.35)) * 0.25 - Math.max(0, y - mid - s * 0.3) / s;
      if (v > best.v) best = { v, x, y, z };
    }
    this.orbit.target.set(0, mid + s * 0.03, 0);
    this.cam.position.set(best.x, best.y, best.z);
    this.set('orbit');
  }
  /** straight above, north up, with the square's side `share` of the window's height; then down to the overview when `go` is called */
  arrive(share: number): () => void {
    /* the square's usual height: a tower in the middle would put the eye too high */
    let mean = 0;
    for (let i = 0; i < 81; i++)
      mean += this.ground((((i % 9) - 4) / 9) * this.size, ((((i / 9) | 0) - 4) / 9) * this.size) / 81;
    const b = this.orbit.target.clone(),
      to = new Spherical().setFromVector3(this.cam.position.clone().sub(b)),
      a = new Vector3(0, mean, 0),
      up = this.size / (2 * Math.tan((this.cam.fov * Math.PI) / 360) * share);
    if (calm()) return () => {};
    this.place([0, a.y + up, up * 1e-3], a.toArray());
    const from = new Spherical(up, 1e-3, 0);
    /* the short way round */
    to.theta = Math.atan2(Math.sin(to.theta), Math.cos(to.theta));
    return () => (this.glide = { t: 0, from, to, a, b });
  }
  place(p: number[], t: number[]) {
    this.set('orbit');
    this.cam.position.fromArray(p);
    this.orbit.target.fromArray(t);
    this.cam.lookAt(this.orbit.target);
    this.orbit.update();
  }
  stand(x: number, z: number, yaw: number, pitch = 0) {
    this.set('walk');
    this.cam.position.set(x, this.ground(x, z) + 1.7, z);
    this.yaw = yaw;
    this.pitch = pitch;
    this.step(0);
  }
  set(m: Mode) {
    this.glide = null;
    if (m === this.mode) return;
    const was = this.mode;
    this.mode = m;
    this.orbit.enabled = m === 'orbit';
    const d = this.cam.getWorldDirection(new Vector3());
    if (m === 'walk') {
      const t = this.orbit.target,
        h = this.size / 2 - 5,
        [x, z] = this.spot(MathUtils.clamp(t.x, -h, h), MathUtils.clamp(t.z, -h, h));
      this.cam.position.set(x, this.ground(x, z) + 1.7, z);
      this.yaw = Math.atan2(-d.x, -d.z);
      this.pitch = 0.04;
    } else if (was === 'walk') {
      this.orbit.target.copy(this.cam.position);
      this.cam.position.add(new Vector3(-d.x * 220, 130, -d.z * 220));
    }
    if (m === 'fly') this.t = Math.atan2(this.cam.position.z, this.cam.position.x);
    this.onMode(m);
  }
  step(dt: number) {
    const c = this.cam;
    if (this.mode === 'orbit') {
      const g = this.glide;
      if (g) {
        g.t = Math.min(1, g.t + dt / 6);
        const u = g.t * g.t * g.t * (g.t * (g.t * 6 - 15) + 10),
          mix = (k: 'radius' | 'phi' | 'theta') => MathUtils.lerp(g.from[k], g.to[k], u);
        this.orbit.target.lerpVectors(g.a, g.b, u);
        c.position
          .setFromSpherical(new Spherical(mix('radius'), mix('phi'), mix('theta')))
          .add(this.orbit.target);
        if (g.t === 1) this.glide = null;
      }
      this.orbit.update();
      const h = this.size / 2,
        inside = Math.abs(c.position.x) < h && Math.abs(c.position.z) < h,
        floor = inside
          ? this.ground(c.position.x, c.position.z) + 2.5
          : this.wide(c.position.x, c.position.z) + 25;
      if (c.position.y < floor) c.position.y = floor;
    } else if (this.mode === 'fly') {
      this.t += dt * 0.035;
      const r = this.size * (0.36 + 0.1 * Math.sin(this.t * 0.7)),
        x = Math.cos(this.t) * r,
        z = Math.sin(this.t) * r,
        a = this.t + 1.25,
        tx = Math.cos(a) * r * 0.45,
        tz = Math.sin(a) * r * 0.45,
        y = Math.max(
          this.ground(x, z) + 90,
          this.ground(0, 0) + this.size * (0.085 + 0.05 * Math.sin(this.t * 1.3)),
        );
      c.position.lerp(new Vector3(x, y, z), dt ? 1 - Math.exp(-dt * 0.9) : 1);
      this.orbit.target.lerp(new Vector3(tx, this.ground(tx, tz) + 40, tz), dt ? 1 - Math.exp(-dt * 0.9) : 1);
      c.lookAt(this.orbit.target);
    } else {
      const k = this.keys,
        f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0),
        s = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0),
        v = (k.has('ShiftLeft') || k.has('ShiftRight') ? 24 : 5) * dt,
        h = this.size / 2 - 3,
        [x, z] = this.path(
          MathUtils.clamp(c.position.x + (-Math.sin(this.yaw) * f + Math.cos(this.yaw) * s) * v, -h, h),
          MathUtils.clamp(c.position.z + (-Math.cos(this.yaw) * f - Math.sin(this.yaw) * s) * v, -h, h),
          c.position.x,
          c.position.z,
        ),
        y = this.ground(x, z) + 1.7;
      c.position.set(x, dt ? MathUtils.lerp(c.position.y, y, 1 - Math.exp(-dt * 10)) : y, z);
      c.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    }
    c.updateMatrixWorld();
  }
  /** how high the eye is over the ground */
  above() {
    return this.cam.position.y - this.ground(this.cam.position.x, this.cam.position.z);
  }
}
