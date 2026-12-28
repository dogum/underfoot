/** Water that moves: streams in their beds, waterfalls, and the spray where they land. The outlined rivers are part of the ground (ground.ts). */
import { DoubleSide, MeshStandardMaterial } from 'three';
import { withAir } from './air';

/** `vUv` is across (-1 to 1) and metres downstream; the colour is how white the water is there */
export function streamMaterial(): MeshStandardMaterial {
  const m = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.12,
    metalness: 0,
    side: DoubleSide,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });
  m.defines = { USE_UV: '' };
  withAir(
    m,
    s => {
      s.fragmentShader = s.fragmentShader
        .replace(
          '#include <color_fragment>',
          `float fast = vColor.r, run_ = vUv.y - uTime * (.5 + 2.4 * fast);
          float curl = fbm(vec2(vUv.x * 1.7 + vn(vec2(vUv.x * 2., run_ * .5)), run_ * .9));
          float white = smoothstep(.62 - .42 * fast, .86 - .3 * fast, curl) * (.12 + .88 * fast);
          float edge = 1. - smoothstep(.6, 1., abs(vUv.x) + (vn(vW.xz * 1.4) - .5) * .5);
          diffuseColor = vec4(mix(vec3(.022, .034, .03), vec3(.78, .84, .87), white), edge * mix(.72, .95, white));`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          {
            vec2 p_ = vec2(vUv.x * 2.2, run_ * 1.3);
            float a_ = vn(p_), b_ = vn(p_ + vec2(.15, 0.)), c_ = vn(p_ + vec2(0., .15));
            normal = normalize(normal + (viewMatrix * vec4(a_ - b_, 0., a_ - c_, 0.)).xyz * 1.1);
          }`,
        );
    },
    'stream',
  );
  return m;
}

/**
 * Falling water. `vUv` is across and metres fallen; the colour carries the
 * fall's height (over 200 m), which sheet this is, and how far down. Spray
 * cards have 10 added to `vUv.x`, with -1 to 1 both ways within the card, and
 * the wet rock behind has 20.
 */
export function fallMaterial(): MeshStandardMaterial {
  const m = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 1,
    metalness: 0,
    side: DoubleSide,
    transparent: true,
    depthWrite: false,
  });
  m.defines = { USE_UV: '' };
  withAir(
    m,
    s => {
      s.fragmentShader = s.fragmentShader
        .replace(
          '#include <color_fragment>',
          `float big_ = vColor.r * 200., a_;
          vec3 c_ = vec3(.86, .9, .93);
          if (vUv.x > 15.) {
            float x_ = vUv.x - 20.;
            a_ = smoothstep(1., .1, abs(x_) + (fbm(vec2(x_ * 4., vUv.y * .02)) - .5) * .9) * .62 * smoothstep(0., 12., vUv.y);
            c_ = vec3(.075, .07, .064);
          } else if (vUv.x > 5.) {
            vec2 q = vec2(vUv.x - 10., vUv.y);
            float r_ = length(vec2(q.x, q.y * 1.1 + .35 * (1. - abs(q.x))));
            float puff = fbm(vec2(q.x * 2.2 + vColor.g * 9., q.y * 1.8 - uTime * .22) + fbm(q * 2.5 + uTime * .07));
            a_ = smoothstep(1., .1, r_) * smoothstep(.22, .75, puff) * .5;
          } else {
            /* it speeds up as it falls: equal times are longer stretches the lower down */
            float t_ = sqrt(max(vUv.y, 0.) / 4.9), sheet = vColor.g;
            float x_ = vUv.x * (1.6 + big_ * .012) + sheet * 5.3;
            float comets = fbm(vec2(x_ * 3.1 + vn(vec2(x_, t_ * 2.)) * .8, (t_ - uTime) * 2.6));
            float veil = vn(vec2(x_ * 1.3, (t_ - uTime) * .9 + sheet * 3.));
            float side = 1. - smoothstep(.35, 1., abs(vUv.x) + (veil - .5) * .55);
            float thin = mix(1., .62, vColor.b * vColor.r);
            a_ = side * thin * smoothstep(.24, .62, comets * .75 + veil * .35) * mix(1.3, .7, sheet);
          }
          diffuseColor = vec4(c_, min(a_, 1.));
          if (a_ < .004) discard;`,
        )
        /* drops scatter light from every side: the sheet has no dark face */
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          normal = normalize((viewMatrix * vec4(normalize(uSun + vec3(0., .7, 0.)), 0.)).xyz);`,
        );
    },
    'fall',
  );
  return m;
}
