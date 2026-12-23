/** Haze between the eye and the ground, bluer away from the sun and warm towards it. Every material in the scene gets it. */
import { Color, Vector3 } from 'three';
import type { Material, WebGLProgramParametersWithUniforms } from 'three';

export const AIR = {
  uSun: { value: new Vector3(0, 1, 0) },
  uSunCol: { value: new Color(1, 1, 1) },
  uHaze: { value: new Color(0.55, 0.67, 0.82) },
  uGlow: { value: new Color(1, 0.86, 0.66) },
  /** the distance, in metres, at which haze takes 63% */
  uReach: { value: 52000 },
  uTime: { value: 0 },
  /** 0 by day, 1 once the lamps are on */
  uNight: { value: 0 },
};
type Patch = (s: WebGLProgramParametersWithUniforms) => void;
export function withAir(m: Material, more?: Patch, key = '') {
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, AIR);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 wp_ = vec4(transformed, 1.);
        /* PLACED: the shader has put each one where it stands already */
        #if defined(USE_INSTANCING) && !defined(PLACED)
          wp_ = instanceMatrix * wp_;
        #endif
        vW = (modelMatrix * wp_).xyz;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vW;
        uniform vec3 uSun, uSunCol, uHaze, uGlow;
        uniform float uReach, uTime, uNight;
        float h12(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
          return mix(mix(h12(i), h12(i+vec2(1,0)), f.x), mix(h12(i+vec2(0,1)), h12(i+vec2(1,1)), f.x), f.y); }
        float fbm(vec2 p){ return vn(p)*.5 + vn(p*2.13+7.7)*.27 + vn(p*4.31+3.1)*.15 + vn(p*8.7+1.9)*.08; }`,
      )
      /* a clear sky's fill light is far bluer to a camera than to the eye */
      .replace(
        '#include <lights_fragment_maps>',
        `#include <lights_fragment_maps>
        #ifdef RE_IndirectDiffuse
          irradiance = mix(vec3(dot(irradiance, vec3(.3, .59, .11))) * vec3(1.02, 1., .94), irradiance, .35);
        #endif`,
      )
      .replace(
        '#include <tonemapping_fragment>',
        `{
          vec3 ray = vW - cameraPosition; float far_ = length(ray); ray /= far_;
          float thin = exp(-max(0., (vW.y + cameraPosition.y) * .5) / 2600.);
          float f = 1. - exp(-far_ * thin / uReach);
          float toSun = pow(max(dot(ray, uSun), 0.), 6.);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(uHaze, uGlow, toSun * .65), f);
        }
        #include <tonemapping_fragment>`,
      );
    more?.(s);
  };
  m.customProgramCacheKey = () => 'air' + key;
}
