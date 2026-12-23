/** Sky, sun and shadows for an hour of the day at the square's own latitude and date. */
import { Color, DirectionalLight, HemisphereLight, MathUtils, PMREMGenerator, Scene, Vector3 } from 'three';
import type { WebGLRenderer, WebGLRenderTarget } from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { sunAt } from '../src/trees';
import { AIR } from './air';

export const toward = (azimuth: number, elevation: number) => {
  const a = MathUtils.degToRad(azimuth),
    e = MathUtils.degToRad(elevation);
  return new Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
};

export class Light {
  readonly sun = new DirectionalLight(0xffffff, 3);
  readonly sky = new Sky();
  /** light thrown back up by the ground and in from the bright side of the sky */
  readonly bounce = new HemisphereLight(0xe6ebf0, 0x8d8068, 0.5);
  readonly dir = new Vector3(0, 1, 0);
  private made: WebGLRenderTarget | null = null;
  private pmrem: PMREMGenerator;
  private last = { x: 1e9, z: 1e9, r: 0 };
  constructor(
    private r: WebGLRenderer,
    private scene: Scene,
    private lat: number,
    private day: number,
  ) {
    this.pmrem = new PMREMGenerator(r);
    this.sky.scale.setScalar(90000);
    /* after dark the sky keeps a little blue, a glow over the horizon, and its stars */
    const u = this.sky.material.uniforms;
    u.uNight = AIR.uNight;
    u.uDusk = { value: 0 };
    this.sky.material.fragmentShader = this.sky.material.fragmentShader
      .replace(
        'void main() {',
        `uniform float uNight, uDusk;
        float hs_(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
        void main() {`,
      )
      .replace(
        'gl_FragColor = vec4( texColor, 1.0 );',
        `{
          /* the sky model turns the horizon brick red once the sun is down; real ones fade through amber to grey-blue */
          float edge_ = 1. - smoothstep(0., .3, normalize(vWorldPosition - cameraPosition).y), lum_ = dot(texColor, vec3(.3, .59, .11));
          texColor = mix(texColor, lum_ * vec3(1.42, .98, .82), uDusk * edge_ * .8);
        }
        if (uNight > 0.) {
          vec3 up_ = normalize(vWorldPosition - cameraPosition), cell_ = up_ * 260.;
          float rise = max(up_.y, 0.), star = hs_(floor(cell_));
          vec3 dark_ = mix(vec3(.034, .04, .06), vec3(.0045, .0075, .019), smoothstep(0., .42, rise));
          float point_ = smoothstep(.42, .05, length(fract(cell_) - .5)) * step(.9975, star) * smoothstep(.04, .3, rise);
          texColor += (dark_ + vec3(.8, .88, 1.) * point_ * fract(star * 7919.) * .55) * uNight;
        }
        gl_FragColor = vec4( texColor, 1.0 );`,
      );
    u.mieCoefficient.value = 0.004;
    u.mieDirectionalG.value = 0.82;
    u.rayleigh.value = 1.1;
    u.cloudCoverage.value = 0.36;
    u.cloudDensity.value = 0.35;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    scene.add(this.sky, this.sun, this.sun.target, this.bounce);
  }
  hour(h: number) {
    const s = sunAt(this.lat, this.day, h);
    this.dir.copy(toward(s.azimuth, s.elevation));
    const u = this.sky.material.uniforms,
      up = Math.max(0, this.dir.y),
      low = 1 - MathUtils.smoothstep(up, 0.02, 0.45);
    u.sunPosition.value.copy(this.dir);
    u.showSunDisc.value = 0;
    /* light for the shade comes from the sky itself */
    const only = new Scene();
    only.add(this.sky);
    this.made?.dispose();
    this.made = this.pmrem.fromScene(only, 0, 1, 200000);
    this.scene.environment = this.made.texture;
    this.scene.add(this.sky);
    u.showSunDisc.value = 1;
    const day = MathUtils.smoothstep(s.elevation, -4, 6);
    this.sun.color.copy(new Color(1, 0.955, 0.88)).lerp(new Color(1, 0.55, 0.26), low * low);
    this.sun.intensity = 4.2 * MathUtils.smoothstep(s.elevation, -1, 14);
    this.scene.environmentIntensity = 0.17;
    this.bounce.intensity = 1.05 * day;
    /* the eye opens up as the light goes */
    this.r.toneMappingExposure = 0.88 * (1 + 1.25 * low * low);
    u.uDusk.value = 1 - MathUtils.smoothstep(s.elevation, -1, 7);
    /* once the sun is well down the moon takes over its lamp, from the south-east */
    const moon = 1 - MathUtils.smoothstep(s.elevation, -9, -3);
    if (moon > 0) {
      this.dir.copy(toward(138, 41));
      this.sun.color.setRGB(0.56, 0.7, 1);
      this.sun.intensity = 0.3 * moon;
      this.bounce.intensity = 0.05 * moon;
      this.scene.environmentIntensity = 0.17 + 0.5 * moon;
    }
    AIR.uNight.value = 1 - MathUtils.smoothstep(s.elevation, -5, 3);
    AIR.uSun.value.copy(this.dir);
    AIR.uSunCol.value.copy(this.sun.color).multiplyScalar(this.sun.intensity);
    AIR.uHaze.value
      .setRGB(0.5, 0.63, 0.82)
      .lerp(new Color(0.5, 0.42, 0.45), low * 0.7)
      .multiplyScalar(0.05 + 0.8 * day)
      .lerp(new Color(0.03, 0.036, 0.055), moon);
    AIR.uGlow.value
      .setRGB(1, 0.9, 0.74)
      .lerp(new Color(1.25, 0.6, 0.28), low)
      .multiplyScalar(0.05 + 0.9 * day)
      .lerp(new Color(0.03, 0.036, 0.055), moon);
    this.last.r = 0;
    return s;
  }
  /** aim the shadow map at what's in view; true when it must be redrawn */
  aim(x: number, y: number, z: number, r: number): boolean {
    const l = this.last;
    if (l.r && Math.hypot(x - l.x, z - l.z) < l.r * 0.12 && r < l.r * 1.15 && r > l.r * 0.6) return false;
    this.last = { x, z, r };
    const c = this.sun.shadow.camera,
      back = 5200;
    this.sun.target.position.set(x, y, z);
    this.sun.position.copy(this.dir).multiplyScalar(back).add(this.sun.target.position);
    c.left = c.bottom = -r;
    c.right = c.top = r;
    c.near = 100;
    c.far = back * 2;
    c.updateProjectionMatrix();
    const texel = (2 * r) / 4096;
    this.sun.shadow.bias = -0.00004;
    this.sun.shadow.normalBias = Math.max(0.12, texel * 1.6);
    this.sun.shadow.radius = 1.6;
    this.sun.target.updateMatrixWorld();
    return true;
  }
}
