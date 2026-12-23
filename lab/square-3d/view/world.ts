/** A .glb from the builder, put on screen. */
import {
  ACESFilmicToneMapping,
  AgXToneMapping,
  InstancedMesh,
  Mesh,
  MeshStandardMaterial,
  NeutralToneMapping,
  Object3D,
  PCFShadowMap,
  Scene,
  Timer,
  WebGLRenderer,
  DataTexture,
  LinearFilter,
  RedFormat,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Meta } from '../src/meta';
import { fallMaterial, streamMaterial } from './water';
import { AIR } from './air';
import { builtMaterial } from './built';
import { Eye } from './eye';
import { Ears } from './ears';
import { Forest } from './forest';
import { undergrowth } from './grass';
import { heightMap } from './scatter';
import { GROUND, groundMaterial } from './ground';
import { heights, raster } from './heights';
import { Light, toward } from './light';

export interface World {
  /** what's around, for the sound; made the first time it's asked for */
  ears(): Ears;
  /** called after every frame */
  tick: ((dt: number) => void) | null;
  now(): number;
  meta: Meta;
  eye: Eye;
  hour(h: number): { azimuth: number; elevation: number };
  /** the hour the photo was taken */
  photoHour: number;
  layer(name: 'trees' | 'built' | 'photo', on: boolean): void;
  stats(): { fps: number; trees: number; triangles: number; calls: number };
  tone(kind: 'agx' | 'aces' | 'neutral', exposure: number): void;
  /** the ground's height at a point, metres over the square's lowest */
  height(x: number, z: number): number;
  /** how far out trees keep their leaves; for measuring near against far */
  detail(near: number, middle: number): void;
  trunk(x: number, z: number): { d: number } | null;
  /** draw one frame now and wait for the GPU, for pictures */
  frame(): void;
  /** stop the clock and draw from `p` towards `t`, `dt` seconds on from the last such frame, for films */
  pose(p: number[], t: number[], dt: number): void;
}

export async function show(canvas: HTMLCanvasElement, data: ArrayBuffer): Promise<World> {
  const r = new WebGLRenderer({
    canvas,
    antialias: true,
    reversedDepthBuffer: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: location.search.includes('shot'),
  });
  r.toneMapping = NeutralToneMapping;
  r.toneMappingExposure = 0.88;
  r.shadowMap.enabled = true;
  r.shadowMap.type = PCFShadowMap;
  r.shadowMap.autoUpdate = false;
  const gltf = await new GLTFLoader().parseAsync(data, ''),
    meta = gltf.asset.extras as Meta,
    scene = new Scene(),
    aniso = r.capabilities.getMaxAnisotropy(),
    built = new Object3D(),
    flow = new Object3D(),
    trees: InstancedMesh[] = [];
  let core: Mesh | null = null;
  for (const o of [...gltf.scene.children] as Mesh[]) {
    if ((o as InstancedMesh).isInstancedMesh || (o.children[0] as InstancedMesh)?.isInstancedMesh) {
      const t = ((o as InstancedMesh).isInstancedMesh ? o : o.children[0]) as InstancedMesh;
      t.name = o.name;
      trees.push(t);
      continue;
    }
    const m = o.material as MeshStandardMaterial;
    if (o.name === 'ground' || o.name.startsWith('far')) {
      o.material = groundMaterial(
        m,
        o.name === 'ground' ? 'core' : o.name === 'far1' && meta.rings[0].half === meta.size ? 'belt' : 'far',
        aniso,
      );
      o.receiveShadow = true;
      o.castShadow = o.name !== `far${meta.rings.length}`;
      if (o.name === 'ground') core = o;
      scene.add(o);
    } else if (o.name === 'streams' || o.name === 'falls') {
      o.material = o.name === 'falls' ? fallMaterial() : streamMaterial();
      o.receiveShadow = true;
      o.renderOrder = o.name === 'falls' ? 2 : 1;
      flow.add(o);
    } else {
      o.material = builtMaterial(o.name, m);
      o.receiveShadow = true;
      o.castShadow = ['walls', 'roofs', 'roofs-plain', 'bridges', 'steel'].includes(o.name);
      built.add(o);
    }
  }
  scene.add(built, flow);
  const forest = new Forest(r, trees);
  scene.add(forest);
  const h = heights(core!.geometry, meta.size),
    ring = scene.getObjectByName('far1') as Mesh | undefined,
    wide = ring ? heights(ring.geometry, meta.rings[0].half * 2, 512) : h,
    G = 1024,
    cover = new Uint8Array(G * G);
  /* no grass on roads, in the river or through floors */
  const taken = (o: Object3D) => {
    const p = (o as Mesh).geometry?.attributes.position;
    if (p)
      for (let i = 0; i < p.count; i++) {
        const c = Math.floor((p.getX(i) / meta.size + 0.5) * G),
          q = Math.floor((p.getZ(i) / meta.size + 0.5) * G);
        for (let a = -1; a <= 1; a++)
          for (let b = -1; b <= 1; b++)
            if (c + a >= 0 && c + a < G && q + b >= 0 && q + b < G) cover[(q + b) * G + c + a] = 1;
      }
  };
  built.traverse(taken);
  flow.traverse(taken);
  const shade = new DataTexture(forest.shade(meta.size, 2048), 2048, 2048, RedFormat);
  shade.magFilter = shade.minFilter = LinearFilter;
  shade.needsUpdate = true;
  GROUND.uShade.value = shade;
  GROUND.uLeafy.value = 1 - meta.counts.conifers / Math.max(1, meta.counts.trees);
  const ground = core!.material as MeshStandardMaterial,
    lawn = undergrowth({
      size: meta.size,
      height: heightMap(meta.size, G, h, cover),
      photo: ground.map!,
      shade,
      wet: ground.roughnessMap,
    });
  scene.add(lawn);
  const day = meta.photo.date
      ? Math.round(
          (Date.parse(meta.photo.date) - Date.parse(meta.photo.date.slice(0, 4) + '-01-01')) / 864e5,
        ) + 1
      : 200,
    light = new Light(r, scene, meta.lat, day),
    eye = new Eye(canvas, meta.size, h, wide),
    clock = new Timer();
  GROUND.uPhotoSun.value.copy(toward(meta.sun.azimuth, meta.sun.elevation));
  /* roofs, seen from above, are where nobody can stand */
  const B = 2048,
    roofs = built.children
      .filter(o => o.name.startsWith('roofs'))
      .map(o => raster((o as Mesh).geometry, meta.size, B)),
    inside = (x: number, z: number) => {
      const i = Math.round((z / meta.size + 0.5) * (B - 1)) * B + Math.round((x / meta.size + 0.5) * (B - 1));
      return roofs.some(r => r[i] === r[i]);
    };
  eye.path = (x, z, fx, fz) => {
    if (inside(x, z) && !inside(fx, fz)) return [fx, fz];
    const t = forest.visible ? forest.trunk(x, z) : null;
    if (!t || t.d > 1.1 || t.d < 1e-3) return [x, z];
    return [t.x + ((x - t.x) / t.d) * 1.1, t.z + ((z - t.z) / t.d) * 1.1];
  };
  eye.spot = (x, z) => {
    let best = { v: -Infinity, x, z };
    const e = meta.size / 2 - 5;
    for (let a = -30; a <= 30; a++)
      for (let b = -30; b <= 30; b++) {
        const px = x + a * 6,
          pz = z + b * 6;
        if (Math.abs(px) > e || Math.abs(pz) > e || inside(px, pz)) continue;
        const v =
          Math.min(12, forest.trunk(px, pz)?.d ?? 15) -
          Math.hypot(a, b) * 0.15 -
          Math.max(0, Math.abs(h(px + 3, pz) - h(px - 3, pz)) + Math.abs(h(px, pz + 3) - h(px, pz - 3)) - 3) *
            2;
        if (v > best.v) best = { v, x: px, z: pz };
      }
    return [best.x, best.z];
  };
  /* how far out trees are drawn with all their leaves, then with fewer, metres; past that they're pictures */
  const LOD: [number, number] = [95, 420];
  let fps = 60,
    dpr = Math.min(devicePixelRatio, 2),
    slow = 0,
    held = false;
  const fitSize = () => {
    r.setPixelRatio(dpr);
    r.setSize(innerWidth, innerHeight, false);
    eye.cam.aspect = innerWidth / innerHeight;
    eye.cam.updateProjectionMatrix();
    forest.update(eye.cam, ...LOD, true);
  };
  addEventListener('resize', fitSize);
  const draw = (dt: number) => {
    if (!held) eye.step(dt);
    AIR.uTime.value += dt;
    const up = eye.above(),
      c = eye.cam,
      near = Math.min(20, Math.max(0.25, up * 0.06));
    if (Math.abs(near - c.near) > c.near * 0.1) {
      c.near = near;
      c.updateProjectionMatrix();
    }
    c.updateMatrixWorld();
    forest.update(c, ...LOD);
    lawn.visible = up < 45 && GROUND.uPhoto.value > 0;
    /* shadows cover what the eye is on: a street's worth up close, the whole square from above */
    const t =
        eye.mode === 'walk'
          ? c.position
              .clone()
              .add(c.getWorldDirection(c.position.clone()).setY(0).normalize().multiplyScalar(90))
          : eye.orbit.target,
      reach =
        eye.mode === 'walk'
          ? 190
          : Math.min(meta.size * 0.78, Math.max(160, c.position.distanceTo(t) * 0.95));
    if (light.aim(t.x, h(t.x, t.z), t.z, reach)) {
      forest.cast(t.x, t.z, reach * 1.5);
      r.shadowMap.needsUpdate = true;
    }
    light.sky.position.copy(c.position);
    light.sky.material.uniforms.time.value = AIR.uTime.value;
    r.render(scene, c);
  };
  fitSize();
  let ears: Ears | null = null;
  const world: World = {
    ears: () => (ears ??= new Ears(meta, core!, built, flow, forest, h)),
    tick: null,
    now: () => current,
    meta,
    eye,
    photoHour: hourOf(light, meta),
    hour: v => light.hour(v),
    layer(name, on) {
      if (name === 'trees') forest.visible = on;
      if (name === 'built') built.visible = on;
      if (name === 'photo') GROUND.uPhoto.value = on ? 1 : 0;
      light.hour(current);
    },
    stats: () => ({
      fps: Math.round(fps),
      trees: forest.drawn,
      triangles: r.info.render.triangles,
      calls: r.info.render.calls,
    }),
    tone(kind, e) {
      r.toneMapping = { agx: AgXToneMapping, aces: ACESFilmicToneMapping, neutral: NeutralToneMapping }[kind];
      r.toneMappingExposure = e;
    },
    height: h,
    trunk: (x, z) => forest.trunk(x, z),
    detail(near, middle) {
      LOD[0] = near;
      LOD[1] = middle;
      forest.update(eye.cam, near, middle, true);
    },
    frame() {
      draw(0);
      draw(0);
    },
    pose(p, t, dt) {
      if (!held) r.setAnimationLoop(null);
      held = true;
      eye.cam.position.fromArray(p);
      eye.orbit.target.fromArray(t);
      eye.cam.lookAt(eye.orbit.target);
      draw(dt);
    },
  };
  let current = world.photoHour;
  world.hour = v => light.hour((current = v));
  world.hour(current);
  r.setAnimationLoop(() => {
    clock.update();
    const dt = Math.min(0.1, clock.getDelta());
    if (dt > 0) fps += (1 / dt - fps) * 0.05;
    /* a slow machine gets fewer pixels before it gets fewer trees */
    slow = fps < 26 ? slow + 1 : 0;
    if (slow > 90 && dpr > 1) {
      dpr = Math.max(1, dpr - 0.5);
      slow = 0;
      fitSize();
    }
    draw(dt);
    world.tick?.(dt);
  });
  return world;
}
/** the solar hour whose sun matches the one measured in the photo */
function hourOf(light: Light, m: Meta) {
  let best = 10,
    off = Infinity;
  const want = toward(m.sun.azimuth, m.sun.elevation);
  for (let v = 5; v <= 20; v += 0.05) {
    light['dir'].set(0, 0, 0);
    const s = sunFor(m, v),
      d = want.distanceTo(toward(s.azimuth, s.elevation));
    if (d < off) {
      off = d;
      best = v;
    }
  }
  return best;
}
import { sunAt } from '../src/trees';
function sunFor(m: Meta, h: number) {
  const day = m.photo.date
    ? Math.round((Date.parse(m.photo.date) - Date.parse(m.photo.date.slice(0, 4) + '-01-01')) / 864e5) + 1
    : 200;
  return sunAt(m.lat, day, h);
}
