/** Walls with windows, roads with a painted line, roofs, trails and bridges. */
import { DoubleSide, MeshStandardMaterial } from 'three';
import { withAir } from './air';

/**
 * Nobody records what a wall looks like, so each building gets a style of its
 * own by lot: how wide its windows are and how far apart, piers or bands
 * between them, a shopfront at street level. `vUv.x` is metres along the wall,
 * plus a thousand for glass, two for stone, three for a wall with no windows.
 */
const WALL = `float style = floor((vUv.x + 1.) / 1000.), glass_ = step(.5, style) * step(style, 1.5), stone_ = step(1.5, style) * step(style, 2.5), along = vUv.x - style * 1000.;
          vec3 lot = vec3(h12(vColor.rg * 417.3), h12(vColor.gb * 731.9), h12(vColor.br * 263.1));
          vec2 bay = glass_ > .5 ? vec2(1.5, 3.9) : stone_ > .5 ? vec2(mix(2., 3.9, lot.x), mix(3.2, 3.9, lot.y)) : vec2(mix(2.3, 3.3, lot.x), 2.9);
          vec2 span_ = glass_ > .5 ? vec2(.88, .78) : stone_ > .5 ? vec2(mix(.36, .7, lot.y), mix(.46, .66, lot.z)) : vec2(.34, .5);
          float bands = stone_ * step(.82, lot.z), piers = stone_ * step(lot.z, .38);
          span_.x = mix(span_.x, 1.02, bands);
          /* the street floor of anything but a house is mostly shop window */
          float shop = step(.5, style) * step(style, 2.5) * step(vUv.y, 4.4);
          if (shop > .5) { bay = vec2(4.6, 4.4); span_ = vec2(.84, .74); }
          vec2 g = vec2(along, vUv.y) / bay, fw = fwidth(g);
          vec2 mid_ = vec2(.5, glass_ > .5 ? .61 : .54), lo_ = mid_ - span_ * .5, hi_ = mid_ + span_ * .5;
          /* window edges soften to an even tone as they shrink below a pixel, so far walls don't shimmer */
          vec2 e_ = max(fw, vec2(.01)), q_ = fract(g);
          vec2 in_ = smoothstep(lo_ - e_, lo_ + e_, q_) * (1. - smoothstep(hi_ - e_, hi_ + e_, q_));
          float even = (hi_.x - lo_.x) * (hi_.y - lo_.y), blur_ = smoothstep(.35, .9, max(fw.x, fw.y));
          float has = step(0., vUv.y) * step(style, 2.5);
          float pane = h12(floor(g) + floor(vW.xz * .02));
          /* a house has blank stretches of wall */
          float some = style < .5 ? step(.3, h12(floor(g) * 1.7 + lot.xy * 91.)) : 1.;
          float win = mix(in_.x * in_.y * some, even * (style < .5 ? .7 : 1.), blur_) * has;
          float board = mix(smoothstep(.0, .12, fract(vUv.y * 5.)) * .22 + .78, 1., step(.5, style));
          diffuseColor.rgb *= mix(1., board, near_) * (.86 + .28 * vn(vec2(along * .35, vUv.y * .12)));
          diffuseColor.rgb *= 1. - .38 * piers * in_.x * (1. - in_.y) * (1. - blur_) * (1. - shop);
          /* a frame round each window of a house, a sill on stone */
          vec2 o_ = vec2(.045, .035), fr = smoothstep(lo_ - o_ - e_, lo_ - o_ + e_, q_) * (1. - smoothstep(hi_ + o_ - e_, hi_ + o_ + e_, q_));
          float frame_ = clamp(fr.x * fr.y - in_.x * in_.y, 0., 1.) * some * has * (1. - blur_) * (1. - glass_);
          diffuseColor.rgb = mix(diffuseColor.rgb, style < .5 ? vec3(.62, .6, .56) : diffuseColor.rgb * 1.3, frame_ * .85);
          vec3 glassCol = mix(vec3(.028, .034, .042) * (.6 + .9 * pane), diffuseColor.rgb * (.55 + .7 * pane), glass_);
          diffuseColor.rgb = mix(mix(diffuseColor.rgb, vec3(.2, .21, .22), glass_ * .6), glassCol, win * .94);
          /* after dark: offices keep whole floors on, houses a window or two */
          float floor_ = h12(vec2(floor(g.y), lot.x * 57.)), on_ = step(mix(.62, mix(.86, .45, step(.6, floor_)), step(.5, style)), h12(floor(g) + lot.yz * 77.));
          /* too far off to see single windows: patches of floor instead, lit more or less */
          vec2 patch_ = floor(g / vec2(5., 3.));
          float some_ = h12(patch_ + lot.xy * 31.) * h12(patch_.yx + lot.yz * 17.);
          on_ = mix(on_, .05 + .5 * some_, blur_);
          pane = mix(pane, .4, blur_);
          glow_ = mix(vec3(1., .68, .34), vec3(.95, .9, .78), step(.5, style) * step(.35, pane)) * win * max(on_, shop * .9) * (.35 + .9 * pane) * .5;
          /* and the street lights the first floors */
          glow_ += diffuseColor.rgb * vec3(1., .72, .4) * exp(-max(vUv.y, 0.) / 4.5) * .22 * has;
          /* grime and shade where a wall meets the street */
          diffuseColor.rgb *= mix(1., .72, exp(-max(vUv.y, 0.) / 1.6));`;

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
            ? WALL
            : name === 'roads'
              ? `float kind_ = floor((vUv.x + 50.) / 100.), marked = step(.5, kind_) * step(kind_, 1.5), rail_ = step(1.5, kind_), x = vUv.x - kind_ * 100.;
          /* asphalt has no hue of its own: the blue in the photo's came from the sky */
          float tar = min(dot(diffuseColor.rgb, vec3(.3, .59, .11)), .2);
          diffuseColor.rgb = mix(diffuseColor.rgb * .8, tar * vec3(.98, .95, .9), .85) * .74;
          float worn = fbm(vW.xz * .45), grit = vn(vW.xz * 46.) * .5 + vn(vW.xz * 19.) * .5;
          float split = smoothstep(.012, .0, abs(fbm(vW.xz * .55 + 5.) - .5)) * smoothstep(.5, .7, vn(vW.xz * .23)) * exp(-dist / 25.);
          diffuseColor.rgb *= (.72 + .56 * worn) * mix(1., .62 + .76 * grit, exp(-dist / 14.)) * (1. - .45 * split);
          float line_ = smoothstep(.07, .04, abs(abs(x) - .13)) * marked;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.62, .4, .06), line_ * .85);
          /* a railway: stones, a sleeper every 60 cm, two rails 1.435 m apart */
          vec3 stones = vec3(.17, .158, .145) * (.55 + .9 * mix(.5, vn(vW.xz * 23.), exp(-dist / 40.)));
          float tie = step(abs(x), 1.3) * mix(.4, smoothstep(.1, .06, abs(fract(vUv.y / .6) - .5) * .6 - .02), exp(-dist / 60.));
          stones = mix(stones, vec3(.075, .06, .05), tie * .8);
          float steel_ = smoothstep(.09, .04, abs(abs(x) - .7175));
          /* street lamps, one side then the other, every 32 m */
          float lamp_ = floor(vUv.y / 32.), pool = length(vec2(fract(vUv.y / 32.) * 32. - 16., x - (mod(lamp_, 2.) * 2. - 1.) * 3.));
          glow_ = vec3(1., .72, .4) * (exp(-pool * pool / 42.) * .5 + .03) * diffuseColor.rgb * 3.2 * (1. - rail_);
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(stones, vec3(.3, .27, .25), steel_), rail_);`
              : name === 'roofs'
                ? 'diffuseColor.rgb = min(diffuseColor.rgb * .62, vec3(.5)) * mix(1., .8 + .4 * vn(vW.xz * 5.), near_);'
                : name === 'roofs-plain'
                  ? `/* shingles run level, so on a slope they show as lines of equal height; a flat roof has stains and gravel */
          vec3 fn_ = normalize(cross(dFdx(vW), dFdy(vW)));
          float tilt = smoothstep(.99, .95, abs(fn_.y)), row = fract(vW.y / .13), rw = fwidth(vW.y / .13);
          float course = mix(1., .8 + .2 * smoothstep(0., .25, row), tilt * exp(-rw * 3.));
          diffuseColor.rgb *= (.72 + .56 * fbm(vW.xz * .35)) * mix(1., .84 + .32 * vn(vW.xz * 7.), near_) * course;`
                  : name === 'steel'
                    ? 'diffuseColor.rgb *= .86 + .28 * vn(vW.xz * .9 + vW.y);'
                    : 'diffuseColor.rgb *= .78 + .44 * vn(vW.xz * 2.7);'
        }`,
      );
      if (name === 'walls' || name === 'roads')
        s.fragmentShader = s.fragmentShader
          .replace('void main() {', 'vec3 glow_ = vec3(0.);\nvoid main() {')
          .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += glow_ * uNight;');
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
