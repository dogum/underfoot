/** A small writer for binary glTF 2.0: what Blender, Unreal, Unity, Godot and three.js all open. Pure. */
type Arr = Float32Array | Uint32Array | Uint16Array | Uint8Array | Int8Array;
const TYPE = ['', 'SCALAR', 'VEC2', 'VEC3', 'VEC4'];

export class Glb {
  private parts: Uint8Array[] = [];
  private size = 0;
  private used = new Set<string>();
  readonly doc: any = {
    asset: { version: '2.0', generator: 'square-3d' },
    scene: 0,
    scenes: [{ nodes: [] }],
    nodes: [],
    meshes: [],
    materials: [],
    textures: [],
    images: [],
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }],
    accessors: [],
    bufferViews: [],
    buffers: [],
  };
  private view(b: Uint8Array, extra: object = {}): number {
    const pad = (4 - (this.size % 4)) % 4;
    if (pad) {
      this.parts.push(new Uint8Array(pad));
      this.size += pad;
    }
    this.doc.bufferViews.push({ buffer: 0, byteOffset: this.size, byteLength: b.length, ...extra });
    this.parts.push(b);
    this.size += b.length;
    return this.doc.bufferViews.length - 1;
  }
  data(
    a: Arr,
    n: number,
    o: { norm?: boolean; index?: boolean; range?: boolean; loose?: boolean } = {},
  ): number {
    const comp =
        a instanceof Float32Array
          ? 5126
          : a instanceof Uint32Array
            ? 5125
            : a instanceof Uint16Array
              ? 5123
              : a instanceof Int8Array
                ? 5120
                : 5121,
      acc: any = {
        bufferView: this.view(
          new Uint8Array(a.buffer, a.byteOffset, a.byteLength),
          o.loose ? {} : { target: o.index ? 34963 : 34962 },
        ),
        componentType: comp,
        count: a.length / n,
        type: TYPE[n],
      };
    if (o.norm) acc.normalized = true;
    if (o.range) {
      acc.min = new Array(n).fill(Infinity);
      acc.max = new Array(n).fill(-Infinity);
      for (let i = 0; i < a.length; i++) {
        const k = i % n;
        if (a[i] < acc.min[k]) acc.min[k] = a[i];
        if (a[i] > acc.max[k]) acc.max[k] = a[i];
      }
    }
    this.doc.accessors.push(acc);
    return this.doc.accessors.length - 1;
  }
  texture(bytes: Uint8Array, name: string, mimeType = 'image/jpeg'): number {
    this.doc.images.push({ bufferView: this.view(bytes), mimeType, name });
    this.doc.textures.push({ source: this.doc.images.length - 1, sampler: 0, name });
    return this.doc.textures.length - 1;
  }
  material(m: object): number {
    this.doc.materials.push(m);
    return this.doc.materials.length - 1;
  }
  mesh(name: string, attributes: Record<string, number>, indices: number, material: number): number {
    this.doc.meshes.push({ name, primitives: [{ attributes, indices, material }] });
    return this.doc.meshes.length - 1;
  }
  node(n: Record<string, unknown>) {
    this.doc.nodes.push(n);
    this.doc.scenes[0].nodes.push(this.doc.nodes.length - 1);
  }
  extension(...names: string[]) {
    for (const n of names) this.used.add(n);
  }
  bytes(extras: object): Uint8Array {
    this.doc.asset.extras = extras;
    this.doc.buffers = [{ byteLength: this.size }];
    if (this.used.size) {
      this.doc.extensionsUsed = [...this.used];
      this.doc.extensionsRequired = [...this.used];
    }
    let js = new TextEncoder().encode(JSON.stringify(this.doc));
    if (js.length % 4) {
      const p = new Uint8Array(js.length + 4 - (js.length % 4)).fill(32);
      p.set(js);
      js = p;
    }
    const bin = Math.ceil(this.size / 4) * 4,
      out = new Uint8Array(12 + 8 + js.length + 8 + bin),
      v = new DataView(out.buffer);
    v.setUint32(0, 0x46546c67, true);
    v.setUint32(4, 2, true);
    v.setUint32(8, out.length, true);
    v.setUint32(12, js.length, true);
    v.setUint32(16, 0x4e4f534a, true);
    out.set(js, 20);
    v.setUint32(20 + js.length, bin, true);
    v.setUint32(24 + js.length, 0x004e4942, true);
    let at = 28 + js.length;
    for (const p of this.parts) {
      out.set(p, at);
      at += p.length;
    }
    return out;
  }
}
