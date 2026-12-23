/** The ground's material: the photo with its own daylight divided out, rock grain on cliffs, grain up close, and water where the map has it. */
import { DataTexture, MeshStandardMaterial, SRGBColorSpace, Vector3 } from 'three';
import type { Texture } from 'three';
import { withAir } from './air';

export const GROUND = {
  uPhotoSun: { value: new Vector3(0, 1, 0) },
  uPhoto: { value: 1 },
  /** the share of the square's trees that drop their leaves */
  uLeafy: { value: 0 },
  uShade: { value: new DataTexture(new Uint8Array(4), 1, 1) as Texture },
};

export function groundMaterial(
  from: MeshStandardMaterial,
  /** the square itself, the sharp belt round it, or the country beyond */
  kind: 'core' | 'belt' | 'far',
  aniso: number,
): MeshStandardMaterial {
  const core = kind === 'core',
    /* the square and the belt know where their water is */
    wets = !!from.roughnessMap,
    map = from.map as Texture,
    rel = from.normalMap as Texture;
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = aniso;
  rel.anisotropy = Math.min(4, aniso);
  const m = new MeshStandardMaterial({
    map,
    normalMap: rel,
    roughnessMap: wets ? from.roughnessMap : null,
    roughness: 1,
    metalness: 0,
  });
  withAir(
    m,
    s => {
      Object.assign(s.uniforms, GROUND);
      s.fragmentShader = s.fragmentShader
        .replace(
          '#include <clipping_planes_pars_fragment>',
          '#include <clipping_planes_pars_fragment>\nuniform vec3 uPhotoSun; uniform float uPhoto; uniform sampler2D uShade; uniform float uLeafy;',
        )
        .replace(
          '#include <map_fragment>',
          `vec3 wn = texture2D(normalMap, vNormalMapUv).xyz * 2. - 1.;
          wn = normalize(vec3(wn.x, wn.z, -wn.y));
          float steep = smoothstep(.64, .34, wn.y);
          vec3 pic = texture2D(map, vMapUv).rgb;
          /* on a wall the photo is one pixel smeared down many metres: take its broad colour and let grain do the rest */
          vec3 broad = textureLod(map, vMapUv, ${{ core: '4.5', belt: '3.8', far: '3.' }[kind]}).rgb;
          float bl = dot(broad, vec3(.3, .59, .11));
          pic = mix(pic, mix(vec3(bl), broad, .6) * vec3(1.04, 1., .95) + .035, steep * .88);
          ${
            core && wets
              ? `/* and behind trees even the broad colour is the trees': what stands that steep is rock */
          float hid = smoothstep(.12, .4, texture2D(roughnessMap, vRoughnessMapUv).b);
          pic = mix(pic, (bl * .5 + .09) * vec3(1.08, 1., .9), steep * hid * .9);`
              : ''
          }
          float dist = length(vW - cameraPosition);
          /* the photo was lit by the sun of its own morning: divide that out, so any hour can light it again */
          float lit = .42 + .78 * max(dot(wn, uPhotoSun), 0.);
          vec3 alb = pic / mix(1., lit, .8);
          /* lift the shade that trees and cliffs left in the photo */
          float lum = dot(alb, vec3(.35, .6, .05));
          /* shade in the photo is lit by blue sky alone: take the blue back out before lighting it again */
          float dim = exp(-lum * 20.);
          /* outside the square nothing marks water, but it is the only thing dead flat */
          float land_ = ${core ? '1.' : 'smoothstep(.9995, .996, wn.y)'};
          float tint_ = dot(alb, vec3(.3, .59, .11));
          alb = mix(alb, tint_ * vec3(1.06, 1.05, .74), dim * .85 * land_);
          /* and a shaded floor that is still bluer than it is green is needles and earth */
          float blue = smoothstep(0., .3, (alb.b - alb.g * .82) / max(tint_, .001)) * smoothstep(.2, .07, tint_);
          alb = mix(alb, tint_ * vec3(1.08, 1.02, .8), blue * ${core ? '(1. - steep)' : '.5 * land_'});
          alb *= (1. + .9 * dim) * .66;
          ${
            core
              ? `/* near the eye, ground under trees is what falls from them, and no shadow in the photo is a black hole */
          float below = 0., wood = texture2D(uShade, vMapUv).r, by = exp(-dist / 150.) * (1. - steep);
          alb *= mix(1., clamp(.034 / max(dot(alb, vec3(.3, .59, .11)), .003), 1., 4.), by * .85);
          vec3 duff = mix(vec3(.05, .034, .021), vec3(.11, .076, .045), fbm(vW.xz * 1.1)) * (.62 + .76 * vn(vW.xz * 13.));
          /* fallen needles: short strokes, each small patch lying its own way */
          vec2 pz = vW.xz * 2.6 + (vec2(vn(vW.xz * 3.1), vn(vW.xz * 3.1 + 9.)) - .5) * 1.6;
          float way = h12(floor(pz)) * 6.283, near_ = exp(-dist / 7.);
          float straw = vn(mat2(cos(way), sin(way), -sin(way), cos(way)) * vW.xz * vec2(70., 9.));
          duff *= mix(1., .55 + .9 * smoothstep(.25, .85, straw), near_);
          alb = mix(alb, duff, by * smoothstep(.5, .88, wood + (fbm(vW.xz * .35) - .5) * .4) * .88${wets ? ' * smoothstep(.45, .8, texture2D(roughnessMap, vRoughnessMapUv).b)' : ''});
          ${
            wets
              ? `/* where the photo shows treetops, what's below them has to be made up: old leaves, moss and low green */
          float cover = texture2D(roughnessMap, vRoughnessMapUv).b, thick = smoothstep(.55, .9, cover + (fbm(vW.xz * .3) - .5) * .2);
          below = smoothstep(.12, .4, cover + (vn(vW.xz * .8) - .5) * .16) * (1. - steep);
          vec3 moss = mix(vec3(.032, .044, .018), vec3(.06, .075, .03), vn(vW.xz * 3.7));
          float green = .2 + .55 * smoothstep(.34, .66, fbm(vW.xz * .16 + 31.));
          vec3 floor_ = duff;
          float litter = uLeafy * exp(-dist / 16.);
          if (litter > .03) {
            /* last year's leaves, each its own brown, the later ones lying over the earlier */
            vec3 fallen = duff * .7;
            for (int k = 0; k < 2; k++) {
              vec2 q = vW.xz * (k == 0 ? 9. : 7.) + float(k) * 17.3, cell = floor(q);
              for (int a = -1; a <= 1; a++) for (int b = -1; b <= 1; b++) {
                vec2 o = cell + vec2(a, b), at_ = vec2(h12(o + 3.1), h12(o + 8.7)), e = q - o - at_;
                float turn = h12(o + 5.5) * 6.283, hue = h12(o + 1.7);
                e = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * e;
                float inside = 1. - smoothstep(.75, 1., length(e * vec2(1.5, 2.5 + 1.4 * abs(e.x))));
                vec3 leaf = mix(vec3(.075, .044, .022), hue > .8 ? vec3(.22, .15, .075) : vec3(.14, .085, .045), hue) * (.75 + .5 * smoothstep(0., .1, abs(e.y)));
                fallen = mix(fallen, leaf, inside * step(.25, h12(o + 2.2)));
              }
            }
            floor_ = mix(floor_, fallen, min(1., litter * 1.5));
            green *= 1. - .55 * litter;
          }
          /* a tree on its own stands on whatever grows round it */
          vec3 lawn = mix(vec3(.05, .072, .026), vec3(.088, .105, .045), vn(vW.xz * 2.3) * .6 + fbm(vW.xz * .4) * .4);
          alb = mix(alb, mix(lawn, mix(floor_ * vec3(.92, .95, .92), moss, green), thick), below * .94);`
              : ''
          }`
              : ''
          }
          alb = mix(vec3(.17, .17, .16), alb, uPhoto);
          float close = exp(-dist / 260.), mid_ = exp(-dist / 1400.);
          vec3 an = abs(wn);
          ${
            kind !== 'far'
              ? `/* cliffs: one photo pixel is stretched over many metres of wall, so grain and streaks fill it in */
          vec2 wall = an.x > an.z ? vW.zy : vW.xy;
          float streak = fbm(wall * vec2(.085, .012)), crack = fbm(wall * vec2(.22, .05) + 4.), grain = fbm(wall * vec2(2.7, 1.1));
          alb *= mix(1., (.5 + streak) * (.72 + .56 * crack) * mix(1., .75 + .5 * grain, mid_), steep * .85);
          float g1 = fbm(vW.xz * .9), g2 = vn(vW.xz * 6.5) * .6 + vn(vW.xz * 17.) * .4;
          alb *= mix(1., .74 + .52 * g1, mid_ * .55 * (1. - steep)) * mix(1., .7 + .6 * g2, close * .7);
          float e_ = .22;
          vec2 gr = vec2(fbm((vW.xz + vec2(e_, 0.)) * 1.7) - fbm((vW.xz - vec2(e_, 0.)) * 1.7), fbm((vW.xz + vec2(0., e_)) * 1.7) - fbm((vW.xz - vec2(0., e_)) * 1.7));
          wn = normalize(wn - vec3(gr.x, 0., gr.y) * (.55 * close + .18 * mid_));
          float wgrain = fbm(wall * vec2(1.3, .5) + 9.) - .5;
          wn = normalize(wn + vec3(wgrain, wgrain * .5, -wgrain) * steep * .55 * mid_);`
              : `vec2 wall = an.x > an.z ? vW.zy : vW.xy;
          alb *= mix(1., (.5 + fbm(wall * vec2(.03, .006))) * (.7 + .6 * fbm(wall * vec2(.09, .025) + 4.)), steep * .85);`
          }
          diffuseColor.rgb = alb;`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          wets
            ? `float roughnessFactor = .97;
          float wet = smoothstep(.45, .6, texture2D(roughnessMap, vRoughnessMapUv).r) * step(.93, wn.y + .06)${
            /* the last ring with mapped water lets it go gently, since past it there's only the photo */
            kind === 'far'
              ? ' * smoothstep(0., .22, min(min(vMapUv.x, 1. - vMapUv.x), min(vMapUv.y, 1. - vMapUv.y)))'
              : ''
          };
          if (wet > 0.) {
            vec2 p = vW.xz; float t = uTime, calm = exp(-dist / 700.);
            vec2 a = vec2(vn(p * 1.1 + vec2(t * .5, t * .2)) - vn(p * 1.1 + vec2(.35 + t * .5, t * .2)), vn(p * 1.1 + vec2(t * .5, t * .2)) - vn(p * 1.1 + vec2(t * .5, .35 + t * .2)));
            vec2 b = vec2(vn(p * 3.7 - vec2(t * .8, t * .5)) - vn(p * 3.7 + vec2(.3 - t * .8, -t * .5)), vn(p * 3.7 - vec2(t * .8, t * .5)) - vn(p * 3.7 + vec2(-t * .8, .3 - t * .5)));
            vec2 w_ = (a * .22 + b * .12) * (.25 + .75 * calm);
            wn = normalize(mix(wn, vec3(w_.x, 1., w_.y), wet));
            roughnessFactor = mix(.97, .07, wet);
            /* what's left of the photo is the river bed seen through the water */
            diffuseColor.rgb = mix(diffuseColor.rgb, pic * vec3(.42, .5, .46), wet);
          }`
            : 'float roughnessFactor = 1.;',
        )
        .replace(
          '#include <lights_fragment_maps>',
          `#include <lights_fragment_maps>
${core ? '#if defined(RE_IndirectDiffuse)\n          irradiance *= 1. - .32 * wood * exp(-dist / 400.);\n#endif' : ''}
${wets ? '#if defined(RE_IndirectSpecular)\n          radiance *= mix(1., 1.15, wet);\n#endif' : ''}`,
        )
        .replace(
          '#include <lights_physical_fragment>',
          `#include <lights_physical_fragment>\n${wets ? 'if (wet < .5) ' : ''}{ material.specularColor *= .35; material.specularColorBlended *= .35; material.specularF90 = .12; }`,
        )
        .replace(
          '#include <opaque_fragment>',
          core
            ? `/* sun that finds its way down between the leaves: more of it the higher the sun */
          float gap = vn(vW.xz * .55 + vec2(sin(uTime * .5) * .05, 0.)) * .55 + vn(vW.xz * 1.9 + vec2(sin(uTime * .9) * .12, cos(uTime * .7) * .1)) * .45;
          outgoingLight += diffuseColor.rgb * uSunCol * smoothstep(.6, .78, gap) * wood * max(0., uSun.y) * exp(-dist / 120.) * .5;
          #include <opaque_fragment>`
            : '#include <opaque_fragment>',
        )
        .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(wn, 0.)).xyz);');
    },
    kind + (wets ? '-wet' : ''),
  );
  return m;
}
