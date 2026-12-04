import { describe, expect, it } from "vitest";
import {
  applyAnimationAt,
  bufferViewsOf,
  canWritePointer,
  decodeDataUri,
  gateObjectModelGet,
  lookupObjectModelPointer,
  omIndicesInRange,
  resolveEmbeddedBuffers,
  resolveGltfBuffers,
  resolveOmRef
} from "../src/index.js";
import { BinBuilder, binView } from "./animation-fixtures.js";

const asset = () => ({
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [{ mesh: 0, children: [1], extensions: { KHR_lights_punctual: { light: 0 }, KHR_node_visibility: { visible: true } } }, { matrix: new Array(16).fill(0) }],
  meshes: [{ primitives: [{ material: 0 }, {}] }],
  materials: [{ doubleSided: true, pbrMetallicRoughness: { roughnessFactor: 0.5 }, extensions: { KHR_materials_clearcoat: { clearcoatFactor: 0.1 } } }],
  extensions: { KHR_lights_punctual: { lights: [{ type: "point" }] } }
});
const resolveNothing = (pointer: string) => ({ value: /translation|Factor/.test(pointer) ? (pointer.endsWith("translation") ? [0, 0, 0] : 0) : undefined, isValid: true });

describe("Object Model table gate", () => {
  it("rejects writes to every read-only template (Specification.adoc l.4129-4131)", () => {
    const g = asset();
    for (const [pointer, sig] of [
      ["/nodes/1/matrix", "float4x4"],
      ["/materials/0/doubleSided", "bool"],
      ["/nodes.length", "int"],
      ["/nodes/0/mesh", "ref"],
      ["/meshes/0/primitives/0/material", "ref"],
      ["/nodes/0/globalMatrix", "float4x4"]
    ] as const) {
      expect(canWritePointer(pointer, sig, resolveNothing, g), pointer).toBe(false);
    }
    expect(canWritePointer("/nodes/0/translation", "float3", resolveNothing, g)).toBe(true);
    expect(canWritePointer("/materials/0/extensions/KHR_materials_clearcoat/clearcoatFactor", "float", resolveNothing, g)).toBe(true);
  });

  it("resolves primitive and light references", () => {
    const g = asset();
    expect(gateObjectModelGet(g, "/meshes/0/primitives/1", "ref")).not.toBeNull();
    expect(resolveOmRef(g, "/meshes/0/primitives/1")).toEqual({ value: "/meshes/0/primitives/1", isValid: true });
    expect(resolveOmRef(g, "/meshes/0/primitives/0/material")).toEqual({ value: "/materials/0", isValid: true });
    expect(resolveOmRef(g, "/meshes/0/primitives/1/material").isValid).toBe(false);
    expect(resolveOmRef(g, "/nodes/0/extensions/KHR_lights_punctual/light")).toEqual({ value: "/extensions/KHR_lights_punctual/lights/0", isValid: true });
    expect(resolveOmRef(g, "/nodes/1/parent")).toEqual({ value: "/nodes/0", isValid: true });
    expect(resolveOmRef(g, "/nodes/0/parent").isValid).toBe(false);
  });

  it("treats an index past the array end as unresolvable", () => {
    const g = asset();
    for (const pointer of ["/nodes/2", "/materials/1", "/meshes/0/primitives/2", "/nodes/0/children/1", "/extensions/KHR_lights_punctual/lights/1", "/animations/0", "/nodes/5/translation"]) {
      expect(gateObjectModelGet(g, pointer, pointer.endsWith("translation") ? "float3" : "ref"), pointer).toBeNull();
      expect(omIndicesInRange(g, pointer), pointer).toBe(false);
    }
    expect(omIndicesInRange(g, "/nodes/1")).toBe(true);
  });

  it("requires the exact Object Model type (Specification.adoc l.4112)", () => {
    const g = asset();
    expect(gateObjectModelGet(g, "/nodes.length", "int")).not.toBeNull();
    expect(gateObjectModelGet(g, "/nodes.length", "float")).toBeNull();
    expect(gateObjectModelGet(g, "/nodes/0/translation", "float4")).toBeNull();
    expect(gateObjectModelGet(g, "/materials/0/doubleSided", "int")).toBeNull();
  });

  it("does not know unrelated properties and float[] node weights", () => {
    const g = asset();
    expect(lookupObjectModelPointer("/nodes/0/foo")).toBeNull();
    expect(canWritePointer("/nodes/0/foo", "float", resolveNothing, g)).toBe(false);
    expect(canWritePointer("/nodes/0/weights", "float", resolveNothing, g)).toBe(false);
    expect(gateObjectModelGet(g, "/nodes/0/extras/x", "float")).toBe("extras");
  });
});

describe("KHR_animation_pointer channels", () => {
  function fixture(opts: { interpolation?: string; output: number[]; type: string; pointer: string; times?: number[]; comps: number; bool?: boolean }) {
    const b = new BinBuilder();
    const input = b.floats("SCALAR", opts.times ?? [0, 1], 1);
    let output: number;
    if (opts.bool) {
      output = b.accessor({ bufferView: b.bufferView(BinBuilder.intBytes(opts.output, 1, false)), componentType: 5121, count: opts.output.length, type: "SCALAR" });
    } else {
      output = b.floats(opts.type, opts.output, opts.comps);
    }
    const { gltf, bin } = b.build();
    Object.assign(gltf, asset(), { accessors: gltf.accessors, bufferViews: gltf.bufferViews, buffers: gltf.buffers });
    gltf.animations = [
      {
        samplers: [{ input, output, interpolation: opts.interpolation }],
        channels: [{ sampler: 0, target: { path: "pointer", extensions: { KHR_animation_pointer: { pointer: opts.pointer } } } }]
      }
    ];
    return { gltf, bin };
  }
  const run = (fx: { gltf: any; bin: Uint8Array }, t: number) => {
    const writes: Array<[string, unknown]> = [];
    applyAnimationAt({ gltf: fx.gltf, glbBin: binView(fx.bin) }, 0, t, (p, v) => writes.push([p, v]));
    return writes;
  };

  it("LINEAR float scalar on a material factor writes a number", () => {
    const fx = fixture({ pointer: "/materials/0/pbrMetallicRoughness/roughnessFactor", type: "SCALAR", output: [0, 1], comps: 1 });
    run(fx, 0.25);
    expect(fx.gltf.materials[0].pbrMetallicRoughness.roughnessFactor).toBeCloseTo(0.25, 6);
  });

  it("extension property (KHR_materials_clearcoat) and STEP", () => {
    const fx = fixture({ pointer: "/materials/0/extensions/KHR_materials_clearcoat/clearcoatFactor", type: "SCALAR", output: [0.2, 0.9], comps: 1, interpolation: "STEP" });
    run(fx, 0.9);
    expect(fx.gltf.materials[0].extensions.KHR_materials_clearcoat.clearcoatFactor).toBeCloseTo(0.2, 6);
    run(fx, 1);
    expect(fx.gltf.materials[0].extensions.KHR_materials_clearcoat.clearcoatFactor).toBeCloseTo(0.9, 6);
  });

  it("node translation (VEC3) and slerp for node rotation", () => {
    const fx = fixture({ pointer: "/nodes/1/translation", type: "VEC3", output: [0, 0, 0, 2, 4, 6], comps: 3 });
    delete fx.gltf.nodes[1].matrix; // TRS node (the fixture's node 1 is a matrix-only node)
    run(fx, 0.5);
    expect(fx.gltf.nodes[1].translation).toEqual([1, 2, 3]);
    const s = Math.SQRT1_2;
    const rot = fixture({ pointer: "/nodes/1/rotation", type: "VEC4", output: [0, 0, 0, 1, 0, 0, s, s], comps: 4 });
    delete rot.gltf.nodes[1].matrix;
    run(rot, 0.5);
    const q = rot.gltf.nodes[1].rotation as number[];
    expect(Math.hypot(...q)).toBeCloseTo(1, 6); // slerp stays unit length
    expect(q[2]).toBeCloseTo(Math.sin(Math.PI / 8), 5);
  });

  it("a matrix-only node: translation updates the matrix's last column, rotation / scale channels are skipped", () => {
    const fx = fixture({ pointer: "/nodes/1/translation", type: "VEC3", output: [0, 0, 0, 2, 4, 6], comps: 3 });
    run(fx, 0.5);
    expect(fx.gltf.nodes[1].translation).toBeUndefined();
    expect((fx.gltf.nodes[1].matrix as number[]).slice(12, 15)).toEqual([1, 2, 3]);
    const s = Math.SQRT1_2;
    const rot = fixture({ pointer: "/nodes/1/rotation", type: "VEC4", output: [0, 0, 0, 1, 0, 0, s, s], comps: 4 });
    expect(run(rot, 0.5)).toEqual([]);
    expect(rot.gltf.nodes[1].rotation).toBeUndefined();
  });

  it("CUBICSPLINE float", () => {
    // key0: in=0 v=0 out=1; key1: in=1 v=1 out=0 (dt=1) -> mid hermite value 0.5 + (b0 - a1)/8
    const fx = fixture({ pointer: "/materials/0/pbrMetallicRoughness/roughnessFactor", type: "SCALAR", output: [0, 0, 1, 1, 1, 0], comps: 1, interpolation: "CUBICSPLINE" });
    run(fx, 0.5);
    expect(fx.gltf.materials[0].pbrMetallicRoughness.roughnessFactor).toBeCloseTo(0.5 + (1 - 1) / 8, 6);
  });

  it("bool via STEP unsigned byte; bool with LINEAR is skipped", () => {
    const fx = fixture({ pointer: "/materials/0/extensions/KHR_materials_clearcoat/foo", type: "SCALAR", output: [1, 0], comps: 1, bool: true, interpolation: "STEP" });
    expect(run(fx, 1)).toEqual([]); // not an Object Model property
    const ok = fixture({ pointer: "/nodes/0/extensions/KHR_node_visibility/visible", type: "SCALAR", output: [1, 0], comps: 1, bool: true, interpolation: "STEP" });
    const writes = run(ok, 1);
    expect(writes).toEqual([["/nodes/0/extensions/KHR_node_visibility/visible", false]]);
    expect(ok.gltf.nodes[0].extensions.KHR_node_visibility.visible).toBe(false);
    const bad = fixture({ pointer: "/nodes/0/extensions/KHR_node_visibility/visible", type: "SCALAR", output: [1, 0], comps: 1, bool: true, interpolation: "LINEAR" });
    expect(run(bad, 1)).toEqual([]);
  });

  it("skips read-only targets and wrong accessor widths", () => {
    expect(run(fixture({ pointer: "/materials/0/doubleSided", type: "SCALAR", output: [0, 1], comps: 1 }), 1)).toEqual([]);
    expect(run(fixture({ pointer: "/nodes/0/translation", type: "VEC4", output: [0, 0, 0, 0, 1, 1, 1, 1], comps: 4 }), 1)).toEqual([]);
    expect(run(fixture({ pointer: "/materials/5/pbrMetallicRoughness/roughnessFactor", type: "SCALAR", output: [0, 1], comps: 1 }), 1)).toEqual([]);
  });
});

describe("glTF buffer sources", () => {
  const b64 = (bytes: number[]) => Buffer.from(bytes).toString("base64");

  it("decodes data URIs (base64 and percent-encoded)", () => {
    expect(Array.from(decodeDataUri(`data:application/octet-stream;base64,${b64([1, 2, 3, 250, 255])}`)!)).toEqual([1, 2, 3, 250, 255]);
    expect(Array.from(decodeDataUri("data:application/octet-stream,%01%02A")!)).toEqual([1, 2, 65]);
    expect(decodeDataUri("buffer.bin")).toBeNull();
  });

  it("resolves GLB BIN, data URI and external buffers", async () => {
    const gltf = { buffers: [{ byteLength: 2 }, { byteLength: 3, uri: `data:;base64,${b64([7, 8, 9])}` }, { byteLength: 1, uri: "ext%20a.bin" }] };
    const embedded = resolveEmbeddedBuffers(gltf, new Uint8Array([5, 6]));
    expect(embedded.map((x) => (x ? Array.from(x) : null))).toEqual([[5, 6], [7, 8, 9], null]);
    const seen: string[] = [];
    const all = await resolveGltfBuffers(gltf, {
      glbBin: new Uint8Array([5, 6]),
      loadExternal: async (uri) => {
        seen.push(uri);
        return new Uint8Array([42]).buffer;
      }
    });
    expect(seen).toEqual(["ext%20a.bin"]);
    expect(all.map((x) => Array.from(x!))).toEqual([[5, 6], [7, 8, 9], [42]]);
    const failing = await resolveGltfBuffers(gltf, { loadExternal: () => Promise.reject(new Error("x")) });
    expect(failing[2]).toBeNull();
  });

  it("samples animation data that lives in a data URI buffer and in a second external buffer", () => {
    const b = new BinBuilder();
    const input = b.floats("SCALAR", [0, 1], 1);
    const output = b.floats("VEC3", [0, 0, 0, 4, 4, 4], 3);
    const { gltf, bin } = b.build();
    // times in buffer 0 (as embedded data), translations moved to a second buffer.
    gltf.bufferViews[input].buffer = 0;
    gltf.bufferViews[output] = { buffer: 1, byteOffset: 0, byteLength: 24 };
    gltf.buffers = [{ byteLength: 8, uri: `data:;base64,${b64(Array.from(bin.subarray(gltf.bufferViews[input].byteOffset, gltf.bufferViews[input].byteOffset + 8)))}` }, { byteLength: 24, uri: "out.bin" }];
    gltf.bufferViews[input].byteOffset = 0;
    const external = new Uint8Array(BinBuilder.f32Bytes([0, 0, 0, 4, 4, 4]));
    gltf.animations = [{ samplers: [{ input, output }], channels: [{ sampler: 0, target: { node: 0, path: "translation" } }] }];
    const host = { gltf, glbBin: null, buffers: bufferViewsOf([resolveEmbeddedBuffers(gltf)[0], external]) };
    expect(applyAnimationAt(host, 0, 0.5)).not.toBeNull();
    expect(gltf.nodes[0].translation).toEqual([2, 2, 2]);
  });
});

describe("KHR_texture_transform on extension textureInfos (ObjectModel.adoc l.295)", () => {
  const slots = [
    "KHR_materials_diffuse_transmission/diffuseTransmissionTexture",
    "KHR_materials_diffuse_transmission/diffuseTransmissionColorTexture",
    "KHR_materials_retroreflection/retroreflectionTexture"
  ];
  const fields: Array<[string, "float" | "float2"]> = [["offset", "float2"], ["rotation", "float"], ["scale", "float2"]];
  for (const slot of slots) {
    for (const [field, type] of fields) {
      it(`/materials/0/extensions/${slot}/extensions/KHR_texture_transform/${field} is a ${type} rw row`, () => {
        const pointer = `/materials/0/extensions/${slot}/extensions/KHR_texture_transform/${field}`;
        const g = { materials: [{}] };
        expect(canWritePointer(pointer, type, () => ({ value: type === "float" ? 0 : [0, 0], isValid: true }), g), pointer).toBe(true);
        expect(canWritePointer(pointer, type === "float" ? "float2" : "float", () => ({ value: 0, isValid: true }), g), pointer).toBe(false);
      });
    }
  }
});
