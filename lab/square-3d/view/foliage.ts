/** Leaves: painted sprays of needles or leaves on a few hundred cards per tree, for the trees near the eye. */
import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DoubleSide,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  RGBAFormat,
  SRGBColorSpace,
} from 'three';
import type { Texture } from 'three';
import type { Kind } from '../src/shapes';
import { withAir } from './air';

const rng = (s: number) => () => {
  s = (Math.imul(s, 1664525) + 1013904223) | 0;
  return ((s >>> 8) & 0xffffff) / 0x1000000;
};
/** how wide a typical tree is for its height: what the pictures are taken at */
export const LEAN: Record<Kind, number> = { conifer: 0.19, broadleaf: 0.36 };

/** a spray of needles along a twig, or a clump of leaves: brightness only, the tree brings the colour */
function spray(kind: Kind): Texture {
  const c = document.createElement('canvas'),
    W = (c.width = 256),
    H = (c.height = 256),
    g = c.getContext('2d')!,
    R = rng(kind === 'conifer' ? 5 : 11),
    grey = (v: number, a = 1) => `rgba(${v},${v},${v},${a})`;
  if (kind === 'conifer') {
    g.lineCap = 'round';
    const tuft = (x: number, y: number, dir: number, len: number, light: number) => {
      for (let i = 0; i < 20; i++) {
        const a = dir + (R() - 0.5) * 2.7,
          l = len * (0.55 + R() * 0.6);
        g.strokeStyle = grey(light * (0.6 + R() * 0.55));
        g.lineWidth = 1 + R() * 1.1;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + Math.sin(a) * l, y - Math.cos(a) * l);
        g.stroke();
      }
    };
    /* side twigs, longest a third of the way out, then the tip */
    for (let k = 0; k < 11; k++) {
      const t = 0.05 + (k / 11) * 0.9 + R() * 0.03,
        y = H * (1 - t * 0.92),
        reach = W * 0.44 * Math.sin(Math.PI * Math.min(1, 0.2 + t * 0.82)) * (0.62 + R() * 0.5);
      for (const s of [-1, 1]) {
        const a = s * (1.05 - t * 0.45),
          n = Math.max(1, Math.round(reach / 20));
        for (let j = 0; j <= n; j++) {
          const q = (j / n) * reach;
          tuft(W / 2 + Math.sin(a) * q, y - Math.cos(a) * q * 0.55, a, 19, 120 + 100 * (j / n) + 25 * t);
        }
      }
    }
    g.strokeStyle = grey(70);
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(W / 2, H);
    g.lineTo(W / 2, H * 0.2);
    g.stroke();
  } else {
    for (let i = 0; i < 900; i++) {
      const a = R() * 6.283,
        q = Math.sqrt(R()) * W * 0.46 * (0.68 + 0.2 * Math.sin(a * 5 + 1) + 0.12 * Math.sin(a * 11)),
        x = W / 2 + Math.cos(a) * q,
        y = H / 2 + Math.sin(a) * q;
      g.save();
      g.translate(x, y);
      g.rotate(R() * 6.283);
      g.fillStyle = grey(95 + (i / 900) * 110 + R() * 50);
      g.beginPath();
      g.ellipse(0, 0, 4.5 + R() * 3.5, 2.6 + R() * 1.8, 0, 0, 6.283);
      g.fill();
      g.restore();
    }
  }
  /* clear pixels carry the leaves' own grey, or small mipmaps draw a dark line round every leaf; a canvas would forget it */
  const d = g.getImageData(0, 0, W, H).data,
    up = new Uint8Array(d.length);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4,
        o = ((H - 1 - y) * W + x) * 4,
        clear = d[i + 3] < 24;
      for (let q = 0; q < 3; q++) up[o + q] = clear ? 135 : d[i + q];
      up[o + 3] = d[i + 3];
    }
  const t = new DataTexture(up, W, H, RGBAFormat);
  t.colorSpace = SRGBColorSpace;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** a tree one unit tall and one in radius, built of cards; `rich` is the near one */
export function cards(kind: Kind, rich: boolean, seed = 3): BufferGeometry {
  const pos: number[] = [],
    nor: number[] = [],
    uv: number[] = [],
    col: number[] = [],
    idx: number[] = [],
    R = rng(seed * 7919 + (rich ? 1 : 2)),
    lean = LEAN[kind],
    v = (x: number, y: number, z: number, n: number[], u: number, w: number, c: number) => {
      const l = Math.hypot(...n) || 1;
      pos.push(x, y, z);
      nor.push(n[0] / l, n[1] / l, n[2] / l);
      uv.push(u, w);
      col.push(c, c, c);
      return pos.length / 3 - 1;
    };
  /* bark is marked by brightness over 1.5, and its card coordinates sit where the spray is solid */
  const limb = (a: number[], b: number[], ra: number, rb: number, sides: number) => {
    const base = pos.length / 3;
    for (let i = 0; i < sides; i++) {
      const t = (i / sides) * 6.283,
        x = Math.cos(t),
        z = Math.sin(t);
      v(a[0] + x * ra, a[1], a[2] + z * ra, [x, 0, z], 0.5, 0.45, 1.8);
      v(b[0] + x * rb, b[1], b[2] + z * rb, [x, 0, z], 0.5, 0.45, 1.8);
    }
    for (let i = 0; i < sides; i++) {
      const p = base + i * 2,
        q = base + ((i + 1) % sides) * 2;
      idx.push(p, p + 1, q, q, p + 1, q + 1);
    }
  };
  if (kind === 'conifer') {
    limb([0, -0.03, 0], [0, 0.93, 0], 0.07, 0.012, rich ? 7 : 4);
    const whorls = rich ? 34 : 15,
      arms = rich ? 6 : 5,
      shape = (t: number) => Math.pow(1 - t, 0.72) * Math.min(1, 0.55 + (t - 0.13) * 2.4);
    for (let w = 0; w < whorls; w++) {
      const t = 0.13 + 0.85 * Math.pow(w / (whorls - 1), 0.95),
        off = R() * 6.283,
        n = Math.max(3, Math.round(arms * (1.05 - t * 0.5)));
      for (let i = 0; i < n; i++) {
        /* gaps and broken limbs: no two sides alike */
        if (R() < (rich ? 0.16 : 0.08)) continue;
        const a = off + ((i + R() * 0.9) / n) * 6.283,
          len = Math.max(0.12, shape(t) * (0.5 + R() * 0.72)),
          x = Math.cos(a),
          z = Math.sin(a),
          y = t + (R() - 0.5) * 0.045,
          /* down at the bottom, level in the middle, up near the top */
          rise = ((t - 0.55) * 0.34 - 0.05) * len * lean * 2.2,
          half = len * (rich ? 0.42 : 0.62),
          roll = (R() - 0.5) * 1.3,
          up = [x * 0.62, 0.78, z * 0.62],
          at = (l: number, s: number, bend: number): [number, number, number] => [
            x * l - z * s * Math.cos(roll),
            y + rise * (l / len) - bend + s * Math.sin(roll) * lean,
            z * l + x * s * Math.cos(roll),
          ],
          sag = 0.055 * len * lean * 3;
        const p = [
            at(0, half, 0),
            at(0, -half, 0),
            at(len * 0.55, half, sag * 0.2),
            at(len * 0.55, -half, sag * 0.2),
            at(len * 1.05, half, sag),
            at(len * 1.05, -half, sag),
          ],
          b = pos.length / 3;
        p.forEach((q, k) =>
          v(
            q[0],
            q[1],
            q[2],
            [up[0] - z * (k % 2 ? -0.5 : 0.5), up[1], up[2] + x * (k % 2 ? -0.5 : 0.5)],
            k % 2,
            [0, 0.52, 1][k >> 1],
            [0.34, 0.74, 1][k >> 1] * (0.72 + 0.28 * t),
          ),
        );
        idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3, b + 2, b + 3, b + 4, b + 4, b + 3, b + 5);
      }
    }
    /* the leader */
    for (let k = 0; k < 3; k++) {
      const a = k * 1.047,
        x = Math.cos(a) * 0.06,
        z = Math.sin(a) * 0.06,
        b = pos.length / 3;
      v(-x, 0.92, -z, [0, 1, 0], 0, 0, 0.8);
      v(x, 0.92, z, [0, 1, 0], 1, 0, 0.8);
      v(-x, 1.01, -z, [0, 1, 0], 0, 1, 1);
      v(x, 1.01, z, [0, 1, 0], 1, 1, 1);
      idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
    }
  } else {
    limb([0, -0.03, 0], [0.02, 0.42, 0], 0.09, 0.05, rich ? 7 : 4);
    if (rich)
      for (let i = 0; i < 6; i++) {
        const a = i * 1.05 + R();
        limb(
          [0, 0.26 + R() * 0.12, 0],
          [Math.cos(a) * 0.55, 0.6 + R() * 0.18, Math.sin(a) * 0.55],
          0.04,
          0.012,
          4,
        );
      }
    const n = rich ? 300 : 80,
      size = rich ? 0.36 : 0.6;
    for (let i = 0; i < n; i++) {
      /* evenly over a sphere (golden angle), most near the outside, in five loose lobes */
      const yy = 1 - (2 * (i + 0.5)) / n,
        a = i * 2.39996,
        ph0 = a % 6.28318,
        rr = Math.sqrt(1 - yy * yy),
        lobe = 0.78 + 0.22 * Math.sin(ph0 * 3 + yy * 5 + 1) * Math.cos(yy * 4.2),
        k = (0.5 + 0.5 * Math.pow(R(), 0.6)) * lobe,
        d = [Math.cos(a) * rr, yy, Math.sin(a) * rr],
        c = [d[0] * k * 0.9 * (1 - 0.18 * d[1]), 0.56 + d[1] * k * 0.41, d[2] * k * 0.9 * (1 - 0.18 * d[1])],
        s = size * (0.75 + R() * 0.5),
        /* a card facing roughly outward, turned at random */
        th = Math.acos(Math.max(-1, Math.min(1, yy))) + (R() - 0.5) * 1.1,
        ph = a + (R() - 0.5) * 1.1,
        n1 = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)],
        e1 = [-Math.sin(ph), 0, Math.cos(ph)],
        e2 = [n1[1] * e1[2] - n1[2] * e1[1], n1[2] * e1[0] - n1[0] * e1[2], n1[0] * e1[1] - n1[1] * e1[0]],
        sp = R() * 6.283,
        b = pos.length / 3,
        shade =
          (0.42 + 0.58 * Math.min(1, Math.max(0, (c[1] - 0.24) / 0.6))) * (0.3 + 0.7 * Math.pow(k, 1.6));
      for (const [u, w] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ]) {
        const p = (u - 0.5) * Math.cos(sp) - (w - 0.5) * Math.sin(sp),
          q = (u - 0.5) * Math.sin(sp) + (w - 0.5) * Math.cos(sp);
        v(
          c[0] + (e1[0] * p + e2[0] * q) * s,
          c[1] + (e1[1] * p + e2[1] * q) * s * lean * 1.25,
          c[2] + (e1[2] * p + e2[2] * q) * s,
          [d[0], d[1] + 0.35, d[2]],
          u,
          w,
          shade,
        );
      }
      idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(Float32Array.from(pos), 3));
  g.setAttribute('normal', new BufferAttribute(Float32Array.from(nor), 3));
  g.setAttribute('uv', new BufferAttribute(Float32Array.from(uv), 2));
  g.setAttribute('color', new BufferAttribute(Float32Array.from(col), 3));
  g.setIndex(idx);
  return g;
}

export const DULL =
  '#include <lights_physical_fragment>\nmaterial.specularColor *= .4; material.specularColorBlended *= .4; material.specularF90 = .1;';
export const THROUGH = `float through = pow(max(dot(normalize(vW - cameraPosition), uSun), 0.), 3.) * (1. - bark_);
  outgoingLight += diffuseColor.rgb * uSunCol * through * .16;
  #include <opaque_fragment>`;

/** cards near the eye */
export function leafMaterial(tex: Texture): MeshStandardMaterial {
  const m = new MeshStandardMaterial({
    map: tex,
    vertexColors: true,
    roughness: 0.82,
    metalness: 0,
    side: DoubleSide,
    alphaTest: 0.35,
  });
  withAir(
    m,
    s => {
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime; varying float vBark;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
        vBark = step(1.5, color.r);
        #ifdef USE_INSTANCING
          vec3 at = instanceMatrix[3].xyz;
          float gust = sin(uTime * 1.3 + at.x * .06 + at.z * .045) + .5 * sin(uTime * 2.9 + at.x * .21);
          transformed.xz += gust * .012 * position.y * position.y;
          transformed.y += sin(uTime * 3.1 + position.x * 9. + at.x) * .0016 * length(position.xz);
        #endif`,
        );
      s.fragmentShader = s.fragmentShader
        .replace(
          '#include <clipping_planes_pars_fragment>',
          '#include <clipping_planes_pars_fragment>\nvarying float vBark;',
        )
        .replace(
          '#include <map_fragment>',
          `float bark_ = step(.5, vBark);
          vec4 leaf_ = texture2D(map, vMapUv);
          /* small mipmaps thin a spray out: give the lost cover back */
          vec2 px_ = vMapUv * 256.; float lod_ = max(0., .5 * log2(max(dot(dFdx(px_), dFdx(px_)), dot(dFdy(px_), dFdy(px_)))));
          diffuseColor.a = mix(leaf_.a * (1. + lod_ * .28), 1., bark_);
          diffuseColor.rgb *= mix(leaf_.rgb * 2.1, vec3(1.), bark_);`,
        )
        .replace(
          '#include <color_fragment>',
          '#include <color_fragment>\nif (bark_ > .5) diffuseColor.rgb = vec3(.105, .066, .044) * (.6 + .8 * vn(vec2(vW.x + vW.z, vW.y * .3) * 9.));',
        )
        .replace(
          '#include <normal_fragment_begin>',
          'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;',
        )
        .replace('#include <lights_physical_fragment>', DULL)
        .replace('#include <opaque_fragment>', THROUGH);
    },
    'card',
  );
  return m;
}

export { spray };
