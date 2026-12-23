/** Grass around the eye, where the photo is green and open. It follows the walker by wrapping around, so there's always the same small amount of it. */
import {
  BufferAttribute,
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

const REACH = 42,
  COUNT = 60000;
export function grass(
  size: number,
  ground: (x: number, z: number) => number,
  photo: Texture,
  covered: Uint8Array,
  n: number,
): Mesh {
  const g = new InstancedBufferGeometry(),
    pos: number[] = [],
    idx: number[] = [];
  /* a tuft: five bent blades */
  for (let i = 0; i < 5; i++) {
    const a = i * 1.256 + 0.3,
      x = Math.cos(a),
      z = Math.sin(a),
      b = pos.length / 3,
      l = 0.35 + 0.2 * (i % 3);
    pos.push(
      x * 0.05 - z * 0.012,
      0,
      z * 0.05 + x * 0.012,
      x * 0.05 + z * 0.012,
      0,
      z * 0.05 - x * 0.012,
      x * (0.05 + l * 0.25) - z * 0.008,
      0.6,
      z * (0.05 + l * 0.25) + x * 0.008,
      x * (0.05 + l * 0.25) + z * 0.008,
      0.6,
      z * (0.05 + l * 0.25) - x * 0.008,
      x * (0.05 + l * 0.7),
      1,
      z * (0.05 + l * 0.7),
    );
    idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3, b + 2, b + 3, b + 4);
  }
  g.setAttribute('position', new BufferAttribute(Float32Array.from(pos), 3));
  g.setAttribute(
    'normal',
    new BufferAttribute(
      new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)),
      3,
    ),
  );
  g.setIndex(idx);
  const seed = new Float32Array(COUNT * 4);
  let s = 9;
  for (let i = 0; i < seed.length; i++)
    seed[i] = ((s = (Math.imul(s, 1664525) + 1013904223) | 0) >>> 8) / 0x1000000;
  g.setAttribute('seed', new InstancedBufferAttribute(seed, 4));
  g.instanceCount = COUNT;
  const h = new Float32Array(n * n);
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++)
      h[r * n + c] = covered[r * n + c]
        ? -9999
        : ground(-size / 2 + ((c + 0.5) * size) / n, -size / 2 + ((r + 0.5) * size) / n);
  const tex = new DataTexture(h, n, n, RedFormat, FloatType);
  tex.magFilter = tex.minFilter = LinearFilter;
  tex.needsUpdate = true;
  const m = new MeshStandardMaterial({ roughness: 0.9, side: DoubleSide });
  withAir(
    m,
    u => {
      Object.assign(u.uniforms, {
        uH: { value: tex },
        uPic: { value: photo },
        uSize: { value: new Vector2(size, REACH) },
      });
      u.vertexShader = u.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nattribute vec4 seed; uniform sampler2D uH, uPic; uniform vec2 uSize; uniform float uTime; varying vec3 vC; varying float vY;',
        )
        .replace(
          '#include <begin_vertex>',
          `vec2 R2 = vec2(uSize.y * 2.);
          vec2 at_ = mod(seed.xy * R2 - cameraPosition.xz, R2) - uSize.y;
          float away = length(at_);
          at_ += cameraPosition.xz;
          vec2 uv_ = at_ / uSize.x + .5;
          float y_ = texture2D(uH, uv_).r;
          vec3 c_ = textureLod(uPic, uv_, 2.).rgb;
          float green_ = smoothstep(.0, .035, c_.g - max(c_.r * .93, c_.b)) * smoothstep(.02, .05, c_.g);
          float big = green_ * smoothstep(uSize.y, uSize.y * .6, away) * step(-9000., y_) * step(abs(uv_.x - .5), .499) * step(abs(uv_.y - .5), .499);
          big *= .14 + .3 * seed.z * seed.z * seed.z;
          float t_ = seed.w * 6.283; mat2 rot_ = mat2(cos(t_), sin(t_), -sin(t_), cos(t_));
          vec3 transformed = vec3(rot_ * position.xz * (.5 + big), position.y * big).xzy;
          transformed.xz += (sin(uTime * 1.9 + at_.x * .35 + at_.y * .22) * .09 + .05) * position.y * position.y * big;
          transformed += vec3(at_.x, y_ - .02, at_.y);
          if (big < .02) transformed = vec3(0., -1e5, 0.);
          vC = c_ * (.75 + .5 * fract(seed.w * 13.)); vY = position.y;`,
        );
      u.fragmentShader = u.fragmentShader
        .replace(
          '#include <clipping_planes_pars_fragment>',
          '#include <clipping_planes_pars_fragment>\nvarying vec3 vC; varying float vY;',
        )
        .replace(
          '#include <color_fragment>',
          'diffuseColor.rgb = vC * mix(vec3(.5, .55, .45), vec3(1.25, 1.22, .95), vY) * .85;',
        )
        .replace(
          '#include <normal_fragment_begin>',
          'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;',
        );
    },
    'grass',
  );
  const mesh = new Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  return mesh;
}
