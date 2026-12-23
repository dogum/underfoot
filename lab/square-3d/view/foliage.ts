/** Leaves: painted sprays of needles or leaves, and how light falls on and through them. */
import {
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
import { rng } from './crowns';

/** pixels across a painted spray */
const SHEET: Record<Kind, number> = { conifer: 256, broadleaf: 512 };
/** a spray of needles along a twig, or a clump of leaves: brightness only, the tree brings the colour */
function spray(kind: Kind): Texture {
  const c = document.createElement('canvas'),
    W = (c.width = SHEET[kind]),
    H = (c.height = W),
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
    /* twigs that fork, leaves along them, sky between: a filled clump reads as one giant leaf up close */
    const leaf = (x: number, y: number, a: number, light: number) => {
        const l = 14 + R() * 8;
        g.save();
        g.translate(x, y);
        g.rotate(a);
        g.fillStyle = grey(light);
        g.beginPath();
        g.moveTo(0, 0);
        g.quadraticCurveTo(l * 0.55, -l * 0.42, l * 1.5, 0);
        g.quadraticCurveTo(l * 0.55, l * 0.42, 0, 0);
        g.fill();
        g.restore();
      },
      twig = (x: number, y: number, a: number, len: number, deep: number) => {
        const n = Math.max(2, Math.round(len / 13));
        for (let i = 0; i < n; i++) {
          a += (R() - 0.5) * 0.45;
          const u = x + Math.cos(a) * 13,
            w = y + Math.sin(a) * 13,
            out = Math.hypot(u - W / 2, w - H / 2) / (W / 2);
          if (out > 0.94) break;
          g.strokeStyle = grey(75);
          g.lineWidth = 1 + deep * 0.8;
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(u, w);
          g.stroke();
          x = u;
          y = w;
          for (const s of [-1, 1])
            if (R() < 0.85) leaf(x, y, a + s * (0.6 + R() * 0.8), 135 + 25 * out + R() * 80);
          if (deep && i % 2 === 1)
            twig(x, y, a + (i % 4 === 1 ? -1 : 1) * (0.7 + R() * 0.5), len * 0.42, deep - 1);
        }
        leaf(x, y, a, 170 + R() * 60);
      };
    /* boughs of uneven length, so no two sides of the outline match */
    for (const [k, l] of [0.46, 0.3, 0.44, 0.24, 0.48, 0.34, 0.4].entries())
      twig(W / 2, H / 2, (k / 7) * 6.283 + (R() - 0.5) * 0.6, W * l, 2);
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

export const DULL =
  '#include <lights_physical_fragment>\nmaterial.specularColor *= .4; material.specularColorBlended *= .4; material.specularF90 = .1;';
export const THROUGH = `float through = pow(max(dot(normalize(vW - cameraPosition), uSun), 0.), 3.) * (1. - bark_);
  outgoingLight += diffuseColor.rgb * uSunCol * through * .24;
  #include <opaque_fragment>`;

/** furrowed bark: ridges run up the stem, wander, split and join; a conifer's breaks into plates */
const bark = (kind: Kind) => `if (bark_ > .5) {
  float y_ = vRound.z, w_ = vRound.w * 40.;
  vec2 ring = normalize(vRound.xy + 1e-4), drift = vec2(vn(vec2(y_ * .8, w_)), vn(vec2(y_ * .8, w_ + 9.))) * 1.5;
  /* two sets of ridges leaning opposite ways weave into long diamonds */
  float t_ = y_ * ${kind === 'conifer' ? '.16' : '.3'}, c_ = cos(t_), s_ = sin(t_);
  float ridge = max(vn(mat2(c_, s_, -s_, c_) * ring * ${kind === 'conifer' ? '5.' : '9.'} + drift + w_), vn(mat2(c_, -s_, s_, c_) * ring * ${kind === 'conifer' ? '5.' : '9.'} + drift.yx + w_ + 31.)),
    fine = vn(ring * 27. + drift * 4. + w_ + vec2(vn(vec2(y_ * 5., w_)), 0.) * 2.),
    plate = vn(vec2(dot(ring, vec2(5.1, 3.7)) + w_, y_ * ${kind === 'conifer' ? '3.2' : '2.6'})),
    grit = vn(vec2(dot(ring, vec2(31., 23.)), y_ * 34.));
  float far_ = smoothstep(18., 70., reach_);
  cut_ = smoothstep(.34, .72, ridge * .62 + fine * .2 + plate * .2) * (.8 + .4 * grit);
  float tone_ = mix(cut_, .62, far_);
  vec3 wood_ = mix(${kind === 'conifer' ? 'vec3(.155, .088, .052), vec3(.13, .098, .072)' : 'vec3(.15, .128, .1), vec3(.118, .108, .096)'}, vRound.w);
  /* lichen and moss, on the shaded north side and near the foot */
  float green = smoothstep(.35, .75, vn(vec2(ring.x * 3. + w_, y_ * 1.3)) + .35 * max(0., -ring.y) - .2 * smoothstep(.5, 5., y_)) * .5;
  wood_ = mix(wood_, vec3(.085, .1, .05), green * (1. - far_ * .5));
  diffuseColor.rgb = wood_ * vBark * (.26 + .98 * tone_) * (.45 + .55 * smoothstep(-.1, .9, y_));
}`;

/** cards near the eye */
export function leafMaterial(tex: Texture, kind: Kind): MeshStandardMaterial {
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
        .replace(
          '#include <common>',
          '#include <common>\nuniform float uTime; varying float vBark; varying vec4 vRound;',
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
        vBark = max(0., (color.r - 1.5) * 2.);
        /* round the stem, height over the foot, and a number of its own */
        vRound = vec4(normal.xz, position.y, 0.);
        #ifdef USE_INSTANCING
          vRound.z *= length(instanceMatrix[1].xyz);
          vRound.w = fract(instanceMatrix[3].x * .137 + instanceMatrix[3].z * .291);
          vec3 at = instanceMatrix[3].xyz;
          float gust = sin(uTime * 1.3 + at.x * .06 + at.z * .045) + .5 * sin(uTime * 2.9 + at.x * .21);
          transformed.xz += gust * .012 * position.y * position.y;
          transformed.y += sin(uTime * 3.1 + position.x * 9. + at.x) * .0016 * length(position.xz);
        #endif`,
        );
      s.fragmentShader = s.fragmentShader
        .replace(
          '#include <clipping_planes_pars_fragment>',
          '#include <clipping_planes_pars_fragment>\nvarying float vBark; varying vec4 vRound; float cut_ = 0.;',
        )
        .replace(
          '#include <map_fragment>',
          `float bark_ = step(.05, vBark);
          /* walking through a branch shouldn't fill the view with one leaf */
          float reach_ = length(vW - cameraPosition);
          if (bark_ < .5 && reach_ < 1.1 + 1.3 * h12(gl_FragCoord.xy)) discard;
          ${
            kind === 'broadleaf'
              ? `/* a card seen from its edge is a splinter, so it goes before it gets that thin */
          float face_ = abs(dot(normalize(cross(dFdx(vW), dFdy(vW))), normalize(vW - cameraPosition)));
          if (bark_ < .5 && reach_ < 60. && face_ < .16 + .16 * h12(gl_FragCoord.yx)) discard;`
              : ''
          }
          vec4 leaf_ = texture2D(map, vMapUv);
          /* small mipmaps thin a spray out: give the lost cover back */
          vec2 px_ = vMapUv * ${SHEET[kind]}.; float lod_ = max(0., .5 * log2(max(dot(dFdx(px_), dFdx(px_)), dot(dFdy(px_), dFdy(px_)))));
          diffuseColor.a = mix(leaf_.a * (1. + lod_ * ${kind === 'broadleaf' ? '.13' : '.28'}), 1., bark_);
          ${
            kind === 'broadleaf'
              ? `/* from further off the small mipmaps are one even grey, and a card would be a solid patch: cut it into clumps of leaves */
          float blur_ = smoothstep(1.2, 3.2, lod_) * (1. - bark_);
          vec2 cl_ = vMapUv + vRound.w * 7.3;
          float clump = vn(cl_ * 11.) * .6 + vn(cl_ * 23. + 5.) * .4;
          diffuseColor.a = mix(diffuseColor.a, leaf_.a * .8 + (clump - .5) * 1.5, blur_);
          leaf_.rgb *= 1. + blur_ * (clump - .5) * .9;`
              : ''
          }
          diffuseColor.rgb *= mix(leaf_.rgb * 2.1, vec3(1.), bark_);`,
        )
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + bark(kind))
        .replace(
          '#include <normal_fragment_begin>',
          `vec3 normal = normalize(vNormal);
          if (bark_ > .5 && reach_ < 40.) {
            /* the furrows' own slopes, from how the pattern changes across the screen */
            vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition), r1 = cross(py, normal), r2 = cross(normal, px);
            float det = dot(px, r1), k_ = .022 * exp(-reach_ / 14.);
            normal = normalize(abs(det) * normal - sign(det) * (dFdx(cut_) * r1 + dFdy(cut_) * r2) * k_);
          }
          vec3 nonPerturbedNormal = normal;`,
        )
        .replace('#include <lights_physical_fragment>', DULL)
        .replace('#include <opaque_fragment>', THROUGH);
    },
    'card-' + kind,
  );
  return m;
}

export { spray };
