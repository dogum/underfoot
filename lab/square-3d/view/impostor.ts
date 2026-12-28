/** Far trees as pictures of the near ones, taken once at start-up from four heights with their colour and shape. */
import {
  AmbientLight,
  BufferGeometry,
  Color,
  DoubleSide,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  WebGLRenderTarget,
} from 'three';
import type { Texture, WebGLRenderer } from 'three';
import type { Kind } from '../src/shapes';
import { withAir } from './air';
import { cards, LEAN } from './crowns';
import { DULL, THROUGH } from './foliage';

export interface Impostor {
  geometry: BufferGeometry;
  material: MeshStandardMaterial;
}
/**
 * Pictures of a tree from 0, 30, 60 and 90° up, two trees each, colour in one
 * sheet and shape in another. A flat picture can't shade itself leaf by leaf,
 * so its colour is scaled to match leafy trees seen in the same light: measured
 * over twelve views, and checked by try.mjs.
 */
export function impostor(r: WebGLRenderer, kind: Kind, tex: Texture, style: number): Impostor {
  const S = 256,
    COLS = 4,
    ROWS = 2,
    lean = LEAN[kind],
    sheet = (srgb: boolean) => {
      const t = new WebGLRenderTarget(S * COLS, S * ROWS, {
        generateMipmaps: true,
        minFilter: LinearMipmapLinearFilter,
        magFilter: LinearFilter,
        samples: 4,
      });
      if (srgb) t.texture.colorSpace = SRGBColorSpace;
      t.texture.anisotropy = 2;
      return t;
    },
    colour = sheet(false),
    shape = sheet(false),
    look = new MeshBasicMaterial({ map: tex, vertexColors: true, side: DoubleSide, alphaTest: 0.3 }),
    turn = new ShaderMaterial({
      uniforms: { map: { value: tex } },
      side: DoubleSide,
      vertexShader:
        'varying vec3 n_; varying vec2 u_; varying float b_; attribute vec3 color; void main(){ u_ = uv; b_ = step(1.5, color.r); n_ = normalMatrix * normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader:
        'varying vec3 n_; varying vec2 u_; varying float b_; uniform sampler2D map; void main(){ if (mix(texture2D(map, u_).a, 1., b_) < .3) discard; gl_FragColor = vec4(normalize(n_) * .5 + .5, 1.); }',
    });
  look.onBeforeCompile = s => {
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <color_fragment>',
        'float bk = step(1.5, vColor.r); diffuseColor.rgb = mix(diffuseColor.rgb * 2.1 * vColor.rgb * .5, vec3(.35, .24, .17) * (vColor.r - 1.5) * 2., bk); diffuseColor.a = mix(diffuseColor.a, 1., bk);',
      )
      /* stored as is: linear, no tone curve */
      .replace('#include <tonemapping_fragment>', '')
      .replace('#include <colorspace_fragment>', '');
  };
  const scene = new Scene(),
    was = {
      target: r.getRenderTarget(),
      colour: r.getClearColor(new Color()),
      alpha: r.getClearAlpha(),
      auto: r.autoClear,
      shadow: r.shadowMap.enabled,
    };
  scene.add(new AmbientLight(0xffffff, 1));
  r.shadowMap.enabled = false;
  r.autoClear = false;
  for (const [rt, mat] of [
    [colour, look],
    [shape, turn],
  ] as const) {
    r.setRenderTarget(rt);
    /* black and empty: what's drawn is divided by how much of a pixel it covers, so nothing else may be in there */
    r.setClearColor(0x000000, 0);
    r.clear();
    for (let row = 0; row < ROWS; row++) {
      const m = new Mesh(cards(kind, true, style, 3 + row * 4), mat);
      m.scale.set(lean, 1, lean);
      m.position.y = -0.5;
      const box = new Scene();
      box.add(m);
      for (let c = 0; c < COLS; c++) {
        const e = (c * Math.PI) / 6,
          hh = Math.cos(e) / 2 + lean * Math.sin(e),
          cam = new OrthographicCamera(-lean * 1.08, lean * 1.08, hh * 1.04, -hh * 1.04, 0, 10);
        cam.position.set(0, Math.sin(e) * 4, Math.cos(e) * 4 + 1e-5);
        cam.up.set(0, 1, 0);
        if (c === 3) cam.up.set(0, 0, -1);
        cam.lookAt(0, 0, 0);
        rt.viewport.set(c * S, row * S, S, S);
        rt.scissor.set(c * S, row * S, S, S);
        rt.scissorTest = true;
        r.setRenderTarget(rt);
        r.render(box, cam);
      }
      m.geometry.dispose();
    }
    rt.scissorTest = false;
    rt.viewport.set(0, 0, S * COLS, S * ROWS);
  }
  r.setRenderTarget(was.target);
  r.setClearColor(was.colour, was.alpha);
  r.autoClear = was.auto;
  r.shadowMap.enabled = was.shadow;

  const m = new MeshStandardMaterial({
    map: colour.texture,
    roughness: 0.9,
    metalness: 0,
    side: DoubleSide,
    alphaTest: 0.3,
  });
  m.defines = { ...m.defines, PLACED: '' };
  withAir(
    m,
    s => {
      s.uniforms.uShape = { value: shape.texture };
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vR, vU, vT; varying float vUp;')
        .replace('#include <uv_vertex>', '')
        .replace(
          '#include <begin_vertex>',
          `vec3 foot = instanceMatrix[3].xyz;
          float rad = length(instanceMatrix[0].xyz), tall = instanceMatrix[1].y;
          vec3 mid_ = foot + vec3(0., tall * .5, 0.);
          vT = normalize(cameraPosition - mid_);
          float e_ = asin(clamp(vT.y, 0., 1.));
          vec3 flat_ = abs(vT.y) > .999 ? vec3(0., 0., 1.) : normalize(vec3(vT.x, 0., vT.z));
          vR = normalize(vec3(flat_.z, 0., -flat_.x));
          vU = normalize(cross(vT, vR));
          float hh = cos(e_) * tall * .5 + rad * sin(e_);
          float pick_ = fract(sin(dot(foot.xz, vec2(12.9898, 78.233))) * 43758.5453);
          float flip_ = pick_ > .5 ? 1. : -1.;
          vec3 world_ = mid_ + vR * position.x * rad * 1.08 + vU * position.y * hh * 1.04;
          vec3 transformed = world_;
          vUp = position.y * .5 + .5;
          vec2 cell_ = vec2(clamp(floor(e_ / .5236 + .5), 0., 3.), step(.5, fract(pick_ * 7.)));
          vMapUv = (cell_ + clamp(vec2(position.x * flip_, position.y) * .5 + .5, .004, .996)) / vec2(4., 2.);
          vR *= flip_;`,
        )
        .replace(
          '#include <project_vertex>',
          'vec4 mvPosition = viewMatrix * vec4(world_, 1.); gl_Position = projectionMatrix * mvPosition;',
        )
        .replace(
          '#include <worldpos_vertex>',
          '/* shade falls on the side that faces the eye, not on the middle of the tree */\nvec4 worldPosition = vec4(world_ + vT * rad * .9, 1.);',
        );
      s.fragmentShader = s.fragmentShader
        .replace(
          '#include <clipping_planes_pars_fragment>',
          '#include <clipping_planes_pars_fragment>\nuniform sampler2D uShape; varying vec3 vR, vU, vT; varying float vUp;',
        )
        .replace(
          '#include <map_fragment>',
          `vec4 leaf_ = texture2D(map, vMapUv);
          vec2 px_ = vMapUv * vec2(1024., 512.); float lod_ = max(0., .5 * log2(max(dot(dFdx(px_), dFdx(px_)), dot(dFdy(px_), dFdy(px_)))));
          diffuseColor.a = leaf_.a * (1. + lod_ * .3);
          float bark_ = 0.;
          diffuseColor.rgb = leaf_.rgb * ${kind === 'conifer' ? '1.96' : '1.48'} / max(leaf_.a, .02);`,
        )
        .replace(
          '#include <normal_fragment_begin>',
          'vec4 s_ = texture2D(uShape, vMapUv); vec3 q_ = s_.xyz / max(s_.a, .02) * 2. - 1.; vec3 normal = normalize((viewMatrix * vec4(vR * q_.x + vU * q_.y + vT * q_.z + vec3(0., .15, 0.), 0.)).xyz); vec3 nonPerturbedNormal = normal;',
        )
        .replace('#include <lights_physical_fragment>', DULL)
        .replace('#include <opaque_fragment>', THROUGH);
    },
    'far-tree-' + kind,
  );
  return { geometry: new PlaneGeometry(2, 2), material: m };
}
