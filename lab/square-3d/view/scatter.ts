/** Small things on the ground around the eye. They follow the walker by wrapping around, so there's always the same number of them. */
import {
  BufferGeometry,
  DataTexture,
  DoubleSide,
  FloatType,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  Mesh,
  MeshStandardMaterial,
  RedFormat,
  Vector2,
} from 'three';
import type { Texture } from 'three';
import { withAir } from './air';
import { DULL } from './foliage';

/** what the ground is like, as pictures of the square */
export interface Floor {
  size: number;
  height: DataTexture;
  photo: Texture;
  /** how much of the sky the trees hide */
  shade: Texture;
  /** water, or null where none is mapped */
  wet: Texture | null;
}
/** heights as a picture; -9999 where something is built */
export function heightMap(
  size: number,
  n: number,
  ground: (x: number, z: number) => number,
  covered: Uint8Array,
) {
  const h = new Float32Array(n * n);
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++)
      h[r * n + c] = covered[r * n + c]
        ? -9999
        : ground(-size / 2 + ((c + 0.5) * size) / n, -size / 2 + ((r + 0.5) * size) / n);
  const t = new DataTexture(h, n, n, RedFormat, FloatType);
  t.magFilter = t.minFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}
/**
 * `place` is GLSL that sets `big`, the thing's scale (none under .02), and vC,
 * its colour. It can read seed, at_ (metres), away, wood, wet_, slope_, c_ (the
 * photo) and green_. `bend` moves a corner, and `paint` turns vC into a colour.
 */
export function scatter(
  f: Floor,
  o: {
    name: string;
    shape: BufferGeometry;
    count: number;
    reach: number;
    place: string;
    bend?: string;
    paint: string;
    rough?: number;
  },
): Mesh {
  const g = new InstancedBufferGeometry();
  g.index = o.shape.index;
  for (const k of ['position', 'normal']) g.setAttribute(k, o.shape.attributes[k]);
  const seed = new Float32Array(o.count * 4);
  let s = 9 + o.name.length * 77;
  for (let i = 0; i < seed.length; i++)
    seed[i] = ((s = (Math.imul(s, 1664525) + 1013904223) | 0) >>> 8) / 0x1000000;
  g.setAttribute('seed', new InstancedBufferAttribute(seed, 4));
  g.instanceCount = o.count;
  const m = new MeshStandardMaterial({ roughness: o.rough ?? 0.9, side: DoubleSide });
  withAir(
    m,
    u => {
      Object.assign(u.uniforms, {
        uH: { value: f.height },
        uPic: { value: f.photo },
        uShade: { value: f.shade },
        uWet: { value: f.wet },
        uSize: { value: new Vector2(f.size, o.reach) },
      });
      u.vertexShader = u.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nattribute vec4 seed; uniform sampler2D uH, uPic, uShade, uWet; uniform vec2 uSize; uniform float uTime; varying vec3 vC; varying float vY;',
        )
        .replace(
          '#include <begin_vertex>',
          `vec2 R2 = vec2(uSize.y * 2.);
          vec2 at_ = mod(seed.xy * R2 - cameraPosition.xz, R2) - uSize.y;
          float away = length(at_);
          at_ += cameraPosition.xz;
          vec2 uv_ = at_ / uSize.x + .5;
          float y_ = texture2D(uH, uv_).r, q_ = 3. / uSize.x;
          float slope_ = length(vec2(texture2D(uH, uv_ + vec2(q_, 0.)).r, texture2D(uH, uv_ + vec2(0., q_)).r) - y_) / 3.;
          float wood = texture2D(uShade, uv_).r, wet_ = ${f.wet ? 'step(.4, texture2D(uWet, uv_).r)' : '0.'};
          vec3 c_ = textureLod(uPic, uv_, 2.).rgb;
          float green_ = smoothstep(.0, .035, c_.g - max(c_.r * .93, c_.b)) * smoothstep(.02, .05, c_.g);
          float big = 0.;
          vY = position.y;
          ${o.place}
          big *= smoothstep(uSize.y, uSize.y * .6, away) * step(-9000., y_) * (1. - wet_) * step(abs(uv_.x - .5), .499) * step(abs(uv_.y - .5), .499);
          float t_ = seed.w * 6.283; mat2 rot_ = mat2(cos(t_), sin(t_), -sin(t_), cos(t_));
          vec3 transformed = position;
          transformed.xz = rot_ * transformed.xz;
          transformed *= big;
          ${o.bend ?? ''}
          vec3 n_ = normal; n_.xz = rot_ * n_.xz;
          vNormal = normalize((viewMatrix * vec4(n_, 0.)).xyz);
          transformed += vec3(at_.x, y_ - .02, at_.y);
          if (big < .02) transformed = vec3(0., -1e5, 0.);`,
        );
      u.fragmentShader = u.fragmentShader
        .replace(
          '#include <clipping_planes_pars_fragment>',
          '#include <clipping_planes_pars_fragment>\nvarying vec3 vC; varying float vY;',
        )
        .replace('#include <color_fragment>', `diffuseColor.rgb = ${o.paint};`)
        /* leaves and dry stone don't mirror the sky */
        .replace('#include <lights_physical_fragment>', DULL)
        .replace(
          '#include <normal_fragment_begin>',
          'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;',
        );
    },
    'scatter-' + o.name + (f.wet ? '' : '-dry'),
  );
  const mesh = new Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  return mesh;
}
