/** Walls with windows, roads with a painted line, roofs, trails and bridges. */
import { DoubleSide, MeshStandardMaterial } from 'three';
import { withAir } from './air';

export function builtMaterial(name: string, from: MeshStandardMaterial): MeshStandardMaterial {
  const road = name === 'roads' || name === 'trails' || name === 'bridges',
    m = new MeshStandardMaterial({
      map: from.map,
      vertexColors: name !== 'roofs',
      roughness: from.roughness,
      metalness: 0,
      side: DoubleSide,
      polygonOffset: road,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
  m.defines = { USE_UV: '' };
  withAir(
    m,
    s => {
      s.fragmentShader = s.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float dist = length(vW - cameraPosition), near_ = exp(-dist / 220.);
        ${
          name === 'walls'
            ? `float style = floor((vUv.x + 1.) / 1000.), glass_ = step(.5, style) * step(style, 1.5), along = vUv.x - style * 1000.;
          vec2 bay = mix(vec2(2.7, 3.1), vec2(1.5, 3.9), glass_), g = vec2(along, vUv.y) / bay, fw = fwidth(g);
          vec2 lo_ = mix(vec2(.3, .3), vec2(.06, .22), glass_), hi_ = mix(vec2(.7, .78), vec2(.94, 1.), glass_);
          /* window edges soften to an even tone as they shrink below a pixel, so far walls don't shimmer */
          vec2 e_ = max(fw, vec2(.01)), q_ = fract(g);
          vec2 in_ = smoothstep(lo_ - e_, lo_ + e_, q_) * (1. - smoothstep(hi_ - e_, hi_ + e_, q_));
          float even = (hi_.x - lo_.x) * (hi_.y - lo_.y);
          float win = mix(in_.x * in_.y, even, smoothstep(.35, .9, max(fw.x, fw.y))) * step(0., vUv.y);
          float pane = h12(floor(g) + floor(vW.xz * .02));
          float board = mix(smoothstep(.0, .12, fract(vUv.y * 5.)) * .22 + .78, 1., step(.5, style));
          diffuseColor.rgb *= mix(1., board, near_) * (.86 + .28 * vn(vec2(along * .35, vUv.y * .12)));
          vec3 glassCol = mix(vec3(.028, .034, .042), diffuseColor.rgb * (.55 + .7 * pane), glass_);
          diffuseColor.rgb = mix(mix(diffuseColor.rgb, vec3(.2, .21, .22), glass_ * .6), glassCol, win * .94);`
            : name === 'roads'
              ? `float marked = step(50., vUv.x), x = vUv.x - marked * 100.;
          /* asphalt has no hue of its own: the blue in the photo's came from the sky */
          float tar = min(dot(diffuseColor.rgb, vec3(.3, .59, .11)), .2);
          diffuseColor.rgb = mix(diffuseColor.rgb * .8, tar * vec3(.98, .95, .9), .85) * .74;
          float worn = fbm(vW.xz * .45), grit = vn(vW.xz * 46.) * .5 + vn(vW.xz * 19.) * .5;
          float split = smoothstep(.012, .0, abs(fbm(vW.xz * .55 + 5.) - .5)) * smoothstep(.5, .7, vn(vW.xz * .23)) * exp(-dist / 25.);
          diffuseColor.rgb *= (.72 + .56 * worn) * mix(1., .62 + .76 * grit, exp(-dist / 14.)) * (1. - .45 * split);
          float line_ = smoothstep(.07, .04, abs(abs(x) - .13)) * marked;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.62, .4, .06), line_ * .85);`
              : name === 'roofs'
                ? 'diffuseColor.rgb = min(diffuseColor.rgb * .62, vec3(.5)) * mix(1., .8 + .4 * vn(vW.xz * 5.), near_);'
                : 'diffuseColor.rgb *= .78 + .44 * vn(vW.xz * 2.7);'
        }`,
      );
      if (name === 'walls')
        s.fragmentShader = s.fragmentShader
          .replace(
            '#include <roughnessmap_fragment>',
            'float roughnessFactor = mix(.9, mix(.16, .1, glass_), win * mix(.6, 1., glass_));',
          )
          .replace(
            '#include <lights_fragment_maps>',
            `#include <lights_fragment_maps>
          #ifdef RE_IndirectSpecular
            radiance *= 1. + glass_ * win * (.6 + 4. * pow(1. - abs(dot(normalize(vNormal), normalize(vViewPosition))), 3.));
          #endif`,
          );
    },
    'built-' + name,
  );
  return m;
}
