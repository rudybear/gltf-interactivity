import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  bufferChunkIndex,
  compareVersions,
  convertGlbV3ToV2,
  downlevelTo20,
  getBufferBytes,
  getChunkBytes,
  isValidVersion,
  minVersionAtLeast,
  parseContainer,
  parseVersion,
  resolveJsonPointer,
  validateGltf21,
  writeContainer,
  type Container
} from "../src/index.js";
// @ts-expect-error plain .mjs script without type declarations
import { generate } from "../../../scripts/gen-gltf21-fixtures.mjs";

const FIXTURES = path.resolve(import.meta.dirname, "../../../fixtures/gltf-2.1");
const manifest = JSON.parse(fs.readFileSync(path.join(FIXTURES, "manifest.json"), "utf8")) as {
  files: Array<{ file: string; valid: boolean; features: string[]; expect: any; role?: string }>;
};
const read = (rel: string) => new Uint8Array(fs.readFileSync(path.join(FIXTURES, rel)));
const entry = (rel: string) => manifest.files.find((f) => f.file === rel)!;
type Glb = Container & { kind: "glb" };
const loadGlb = (rel: string) => parseContainer(read(rel)) as Glb;
const loadGltf = (rel: string) => JSON.parse(fs.readFileSync(path.join(FIXTURES, rel), "utf8"));
const codes = (d: Array<{ code: string }>) => d.map((x) => x.code);

describe("fixtures", () => {
  it("regenerating produces byte-identical output (checked-in set is current and deterministic)", () => {
    const a: Map<string, Uint8Array> = generate();
    const b: Map<string, Uint8Array> = generate();
    expect([...a.keys()]).toEqual([...b.keys()]);
    for (const [rel, bytes] of a) {
      expect(Buffer.compare(Buffer.from(bytes), Buffer.from(b.get(rel)!)), `${rel} nondeterministic`).toBe(0);
      expect(Buffer.compare(Buffer.from(bytes), Buffer.from(read(rel))), `${rel} differs from checked-in file`).toBe(0);
    }
  });

  it("manifest lists exactly the files on disk", () => {
    const listed = manifest.files.map((f) => f.file).sort();
    const generated = [...(generate() as Map<string, Uint8Array>).keys()].filter((k) => k !== "manifest.json").sort();
    expect(listed).toEqual(generated);
  });

  for (const f of manifest.files.filter((x) => /\.(gltf|glb)$/.test(x.file) && x.role !== "support")) {
    it(`${f.file}: validity matches manifest`, () => {
      let diagnostics: ReturnType<typeof validateGltf21> = [];
      let thrown: string | undefined;
      try {
        if (f.file.endsWith(".glb")) {
          const c = parseContainer(read(f.file));
          diagnostics = validateGltf21(c.json, c);
          if (c.kind === "glb") {
            for (let i = 0; i < (c.json.buffers ?? []).length; i += 1) getBufferBytes(c, i);
          }
        } else {
          diagnostics = validateGltf21(loadGltf(f.file));
        }
      } catch (e) {
        thrown = (e as Error).message;
      }
      const errors = diagnostics.filter((d) => d.severity === "error");
      if (f.valid) {
        expect(thrown).toBeUndefined();
        expect(errors).toEqual([]);
        for (const w of f.expect.gltfiWarnings ?? []) expect(codes(diagnostics)).toContain(w);
      } else {
        const msg = thrown ?? errors.map((e) => e.message).join("\n");
        expect(msg).toContain(f.expect.errorSubstring);
        if (f.expect.gltfiDiagnostic && !thrown) expect(codes(errors)).toContain(f.expect.gltfiDiagnostic);
      }
    });
  }

  it("every GLB fixture without errors writes back byte-identically", () => {
    for (const f of manifest.files.filter((x) => x.file.endsWith(".glb"))) {
      let c: Container;
      try {
        c = parseContainer(read(f.file));
      } catch {
        continue; // refused (main JSON unknown encoding)
      }
      expect(Buffer.compare(Buffer.from(writeContainer(c) as Uint8Array), Buffer.from(read(f.file))), f.file).toBe(0);
    }
  });
});

describe("version helpers", () => {
  it("accepts and rejects per the spec grammar", () => {
    for (const ok of ["0.0", "0.12", "2.0", "12.34", "999999999.999999999"]) expect(isValidVersion(ok), ok).toBe(true);
    for (const bad of ["+1.0", "2.0.1", "2.00", "01.1", "2", "", "2.", ".1", "1000000000.0", "2.1 ", "a.b"]) {
      expect(isValidVersion(bad), bad).toBe(false);
    }
    expect(isValidVersion(2.1)).toBe(false);
    expect(() => parseVersion("2.00")).toThrow(/Invalid glTF version/);
    expect(parseVersion("2.10")).toEqual({ major: 2, minor: 10 });
  });

  it("compares numerically per component", () => {
    expect(compareVersions("2.0", "3.0")).toBe(-1);
    expect(compareVersions("2.0", "2.1")).toBe(-1);
    expect(compareVersions("2.1", "2.10")).toBe(-1);
    expect(compareVersions("2.10", "3.0")).toBe(-1);
    expect(compareVersions("2.1", "2.1")).toBe(0);
    expect(compareVersions("3.0", "2.99")).toBe(1);
  });

  it("minVersionAtLeast ignores asset.version", () => {
    expect(minVersionAtLeast({ asset: { version: "2.1", minVersion: "2.1" } }, "2.1")).toBe(true);
    expect(minVersionAtLeast({ asset: { version: "2.1", minVersion: "2.10" } }, "2.1")).toBe(true);
    expect(minVersionAtLeast({ asset: { version: "2.1", minVersion: "2.0" } }, "2.1")).toBe(false);
    expect(minVersionAtLeast({ asset: { version: "2.1" } }, "2.1")).toBe(false);
    expect(minVersionAtLeast({ asset: { version: "3.0", minVersion: "bogus" } }, "2.1")).toBe(false);
    expect(minVersionAtLeast({}, "2.1")).toBe(false);
  });
});

describe("GLBv3 container", () => {
  it("parses basic: version, chunk types/encodings, padding, implicit buffer 0", () => {
    const c = loadGlb("glbv3-basic.glb");
    const exp = entry("glbv3-basic.glb").expect;
    expect(c.glbVersion).toBe(3);
    expect(c.chunks.map((x) => x.encoding)).toEqual([0, 0]);
    expect(c.chunks.length).toBe(exp.chunkCount);
    expect(c.jsonChunkIndex).toBe(0);
    expect(c.chunks[0].bytes.length % 8).not.toBe(0);
    expect(c.chunks[0].padding!.length).toBe(8 - (c.chunks[0].bytes.length % 8));
    expect([...c.chunks[0].padding!].every((b) => b === 0)).toBe(true);
    expect(c.binaryChunk).toBeDefined();
    expect(getBufferBytes(c, 0)!.length).toBe(exp.buffers[0].length);
  });

  it("multichunk: buffer.chunk honored; second JSON chunk readable as a buffer", () => {
    const c = loadGlb("glbv3-multichunk.glb");
    expect(c.chunks.length).toBe(4);
    expect(c.jsonChunkIndex).toBe(0);
    expect(bufferChunkIndex(c.json, 1)).toBe(2);
    expect(getBufferBytes(c, 0)!.length).toBe(36);
    expect(getBufferBytes(c, 1)!.length).toBe(6);
    const second = JSON.parse(new TextDecoder().decode(getBufferBytes(c, 2)!));
    expect(second.nodes[0].name).toBe("FromSecondJsonChunk");
    // 36 % 8 == 4 and 6 % 8 == 6: padding present and not counted in lengths
    expect(c.chunks[1].padding!.length).toBe(4);
    expect(c.chunks[2].padding!.length).toBe(2);
  });

  it("non-JSON chunk first: main JSON is the first JSON chunk", () => {
    const c = loadGlb("glbv3-non-json-first.glb");
    expect(c.jsonChunkIndex).toBe(1);
    expect(c.json.asset.minVersion).toBe("2.1");
    expect(c.binaryChunk).toBeUndefined(); // implicit chunk 1 is the JSON chunk
    expect(getBufferBytes(c, 0)!.length).toBe(c.json.buffers[0].byteLength);
  });

  it("unknown encoding: referenced chunk refused lazily, main JSON refused at parse", () => {
    const c = loadGlb("glbv3-unknown-encoding.glb");
    expect(c.chunks[1].encoding).toBe(1);
    expect(() => getBufferBytes(c, 0)).toThrow(/unknown chunk encoding/);
    expect(() => getChunkBytes(c, 1)).toThrow(/unknown chunk encoding/);
    expect(() => parseContainer(read("glbv3-unknown-encoding-main.glb"))).toThrow(/main JSON chunk has unknown chunk encoding/);

    const ok = loadGlb("glbv3-unknown-encoding-unreferenced.glb");
    expect(ok.chunks[2].encoding).toBe(7);
    expect(getBufferBytes(ok, 0)).toBeDefined();
    expect(() => getChunkBytes(ok, 2)).toThrow(/unknown chunk encoding/);
  });

  it("rejects unsupported GLB versions and oversized/MSB-set u64 fields", () => {
    const base = read("glbv3-basic.glb").slice();
    const v = new DataView(base.buffer);
    v.setUint32(4, 4, true);
    expect(() => parseContainer(base)).toThrow(/Unsupported GLB container version 4/);
    v.setUint32(4, 1, true);
    expect(() => parseContainer(base)).toThrow(/Unsupported GLB container version 1/);

    const msb = read("glbv3-basic.glb").slice();
    new DataView(msb.buffer).setBigUint64(8, 1n << 63n, true);
    expect(() => parseContainer(msb)).toThrow(/most significant bit/);

    const big = read("glbv3-basic.glb").slice();
    new DataView(big.buffer).setBigUint64(8, 1n << 60n, true);
    expect(() => parseContainer(big)).toThrow(/MAX_SAFE_INTEGER/);

    const chunkMsb = read("glbv3-basic.glb").slice();
    new DataView(chunkMsb.buffer).setBigUint64(16 + 8, (1n << 63n) | 5n, true);
    expect(() => parseContainer(chunkMsb)).toThrow(/most significant bit/);

    const chunkBig = read("glbv3-basic.glb").slice();
    new DataView(chunkBig.buffer).setBigUint64(16 + 8, 1n << 54n, true);
    expect(() => parseContainer(chunkBig)).toThrow(/MAX_SAFE_INTEGER/);
  });

  it("GLBv2 behaviour unchanged: version recorded, chunks carry no encoding/padding", () => {
    const c = loadGlb("glbv2-with-2.1-json.glb");
    expect(c.glbVersion).toBe(2);
    expect(c.chunks[0].encoding).toBeUndefined();
    expect(c.chunks[0].padding).toBeUndefined();
    expect(c.binaryChunk).toBeDefined();
    expect(getBufferBytes(c, 0)!.length).toBe(c.json.buffers[0].byteLength);
  });

  it("writeContainer with an edited JSON chunk recomputes lengths/padding and keeps other chunks exactly", () => {
    const orig = read("glbv3-multichunk.glb");
    const c = loadGlb("glbv3-multichunk.glb");
    for (const extra of ["", " ", "  ", "   ", "    ", "     ", "      ", "       ", "        "]) {
      const jsonText = c.jsonText + extra;
      const out = writeContainer({ ...c, jsonText }) as Uint8Array;
      const re = parseContainer(out) as Glb;
      expect(re.jsonText).toBe(jsonText);
      expect(re.glbVersion).toBe(3);
      re.chunks.forEach((chunk, i) => {
        if (i === c.jsonChunkIndex) return;
        expect(Array.from(chunk.bytes)).toEqual(Array.from(c.chunks[i].bytes));
        expect(Array.from(chunk.padding!)).toEqual(Array.from(c.chunks[i].padding!));
      });
      // every non-final chunk starts 8-byte aligned; total length field matches
      const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
      expect(Number(view.getBigUint64(8, true))).toBe(out.length);
      let off = 16;
      while (off < out.length) {
        expect(off % 8).toBe(0);
        const len = Number(view.getBigUint64(off + 8, true));
        off = Math.min(Math.ceil((off + 16 + len) / 8) * 8, out.length);
      }
    }
    expect(Buffer.compare(Buffer.from(writeContainer(c) as Uint8Array), Buffer.from(orig))).toBe(0);
  });
});

describe("validateGltf21", () => {
  const base = () => ({ asset: { version: "2.1", minVersion: "2.1" } });
  const diag = (j: any, c?: Container) => validateGltf21(j, c);

  it("version grammar and ordering", () => {
    expect(codes(diag({ asset: { version: "2.00" } }))).toContain("G21001");
    expect(codes(diag({ asset: { version: "2.1", minVersion: "2.01" } }))).toContain("G21002");
    expect(codes(diag({ asset: { version: "2.0", minVersion: "2.1" } }))).toContain("G21003");
    expect(diag({ asset: { version: "2.10", minVersion: "2.9" } })).toEqual([]);
  });

  it("uniqueIds charset, pointer resolution, self reference", () => {
    for (const bad of ["a.b", "a#b", "a/b", "a%b", "", 'a"b', "a b\n", "a\\b", "a[0]"]) {
      expect(codes(diag({ ...base(), nodes: [{}], uniqueIds: { [bad]: { pointer: "/nodes/0" } } })), JSON.stringify(bad)).toContain("G21010");
    }
    expect(diag({ ...base(), nodes: [{}], uniqueIds: { "ok id-1_x": { pointer: "/nodes/0" } } })).toEqual([]);
    expect(codes(diag({ ...base(), uniqueIds: { a: { pointer: "/nodes/0" } } }))).toContain("G21013");
    expect(codes(diag({ ...base(), uniqueIds: { a: { pointer: "" } } }))).toContain("G21011");
    expect(codes(diag({ ...base(), uniqueIds: { a: { pointer: "/uniqueIds/a" } } }))).toContain("G21012");
    expect(resolveJsonPointer({ a: { "b/c": [1, 2] } }, "/a/b~1c/1")).toEqual({ found: true, value: 2 });
    expect(resolveJsonPointer({ a: [1] }, "/a/01").found).toBe(false);
  });

  it("externalAsset/mesh exclusivity and file rules", () => {
    const doc = (extra: any) => ({
      ...base(),
      files: [{ uri: "a.glb", mimeType: "model/gltf-binary" }],
      externalAssets: [{ file: 0 }],
      nodes: [{ externalAsset: 0 }],
      ...extra
    });
    expect(diag(doc({}))).toEqual([]);
    expect(codes(diag(doc({ nodes: [{ externalAsset: 0, mesh: 0 }] })))).toContain("G21040");
    expect(codes(diag(doc({ nodes: [{ externalAsset: 3 }] })))).toContain("G21039");
    expect(codes(diag(doc({ files: [{ uri: "a.png", mimeType: "image/png" }] })))).toContain("G21038");
    expect(codes(diag(doc({ files: [{ uri: "a.glb" }] })))).toContain("G21031");
    expect(codes(diag(doc({ files: [{ uri: "a.glb", bufferView: 0, mimeType: "model/gltf-binary" }] })))).toContain("G21032");
    expect(codes(diag(doc({ files: [{ mimeType: "model/gltf-binary" }] })))).toContain("G21032");
    expect(codes(diag(doc({ externalAssets: [{ file: 5 }] })))).toContain("G21037");
    expect(codes(diag(doc({ files: [{ uri: "a.glb", mimeType: "model/gltf-binary", aliases: [{ alias: "x", file: 9 }] }] })))).toContain("G21036");
  });

  it("shapes: degeneracy, sub-objects, mesh requirements", () => {
    const tri = { primitives: [{ attributes: { POSITION: 0 }, mode: 4 }] };
    const doc = (shape: any, meshes: any[] = [tri]) => ({ ...base(), meshes, shapes: [shape] });
    expect(diag(doc({ type: "sphere", sphere: { radius: 1 } }))).toEqual([]);
    expect(codes(diag(doc({ type: "sphere", sphere: { radius: 0 } })))).toContain("G21045");
    expect(codes(diag(doc({ type: "box", box: { size: [1, 0, 1] } })))).toContain("G21045");
    expect(codes(diag(doc({ type: "cylinder", cylinder: { height: 0 } })))).toContain("G21045");
    expect(codes(diag(doc({ type: "capsule", capsule: { radiusTop: 0, radiusBottom: 0 } })))).toContain("G21045");
    expect(codes(diag(doc({ type: "capsule", capsule: { radiusTop: -1 } })))).toContain("G21045");
    expect(codes(diag(doc({ type: "plane", plane: { sizeX: 0 } })))).toContain("G21045");
    expect(codes(diag(doc({ type: "box", sphere: { radius: 1 } })))).toContain("G21043");
    expect(codes(diag(doc({ type: "mesh" })))).toContain("G21044");
    expect(codes(diag(doc({ type: "convexMesh", convexMesh: {} })))).toContain("G21046");
    expect(diag(doc({ type: "mesh", mesh: { mesh: 0 } }))).toEqual([]);
    expect(codes(diag(doc({ type: "mesh", mesh: { mesh: 0 } }, [{ primitives: [tri.primitives[0], tri.primitives[0]] }])))).toContain("G21047");
    expect(codes(diag(doc({ type: "mesh", mesh: { mesh: 0 } }, [{ primitives: [{ attributes: { POSITION: 0 }, mode: 1 }] }])))).toContain("G21048");
    expect(codes(diag(doc({ type: "mesh", mesh: { mesh: 0 } }, [{ primitives: [{ attributes: {} }] }])))).toContain("G21049");
    expect(diag(doc({ type: "custom_vendor_shape" }))).toEqual([]);
  });

  it("boundingVolume shape must be box or sphere", () => {
    const doc = (type: string) => ({ ...base(), shapes: [{ type, [type]: {} }], nodes: [{ boundingVolume: { shape: 0 } }] });
    expect(diag(doc("box"))).toEqual([]);
    expect(diag(doc("sphere"))).toEqual([]);
    expect(codes(diag(doc("capsule")))).toContain("G21051");
    expect(codes(diag({ ...base(), nodes: [{ boundingVolume: { shape: 0 } }] }))).toContain("G21050");
  });

  it("visible animation sampler must be STEP", () => {
    const doc = (interpolation?: string, ext: any = base()) => ({
      ...ext,
      nodes: [{ visible: true }],
      animations: [{ samplers: [{ input: 0, output: 1, ...(interpolation ? { interpolation } : {}) }], channels: [{ sampler: 0, target: { node: 0, path: "visible" } }] }]
    });
    expect(diag(doc("STEP"))).toEqual([]);
    expect(codes(diag(doc("LINEAR")))).toContain("G21060");
    expect(codes(diag(doc()))).toContain("G21060");
    expect(codes(diag(doc("STEP", { asset: { version: "2.1" } })))).toEqual(expect.arrayContaining(["G21090", "G21091"]));
  });

  it("multi-scene and scene != 0 warn; features without minVersion warn", () => {
    const d = diag({ ...base(), scenes: [{}, {}], scene: 1 });
    expect(d.map((x) => [x.code, x.severity])).toEqual([["G21070", "warning"], ["G21071", "warning"]]);
    const w = diag({
      asset: { version: "2.1" },
      materials: [{ emissiveStrength: 2 }],
      images: [{ mimeType: "image/webp", uri: "a.webp" }]
    });
    expect(codes(w)).toEqual(expect.arrayContaining(["G21092", "G21093"]));
  });

  it("buffer.chunk against a container", () => {
    const c = loadGlb("glbv3-multichunk.glb");
    expect(diag(c.json, c).filter((x) => x.severity === "error")).toEqual([]);
    const bad = structuredClone(c.json);
    bad.buffers[1].chunk = 9;
    expect(codes(diag(bad, { ...c, json: bad }))).toContain("G21084");
    const both = structuredClone(c.json);
    both.buffers[1].uri = "x.bin";
    expect(codes(diag(both, { ...c, json: both }))).toContain("G21081");
    const noSource = structuredClone(c.json);
    delete noSource.buffers[1].chunk;
    expect(codes(diag(noSource, { ...c, json: noSource }))).toContain("G21082");
    expect(codes(diag({ ...c.json }, { kind: "gltf", jsonText: "", json: c.json }))).toContain("G21083");
    // file data from the main JSON chunk is forbidden
    const self = structuredClone(c.json);
    self.buffers.push({ byteLength: 1, chunk: 0 });
    self.bufferViews.push({ buffer: 3, byteLength: 1 });
    self.files.push({ bufferView: 3, mimeType: "model/gltf+json" });
    expect(codes(diag(self, { ...c, json: self }))).toContain("G21034");
    // GLBv2 can only reference chunk 1
    const v2 = loadGlb("glbv2-with-2.1-json.glb");
    const j = structuredClone(v2.json);
    j.buffers[0].chunk = 0;
    expect(codes(diag(j, { ...v2, json: j }))).toContain("G21087");
  });
});

describe("downlevelTo20", () => {
  it("never mutates its input", () => {
    const json = loadGltf("visible.gltf");
    const snapshot = JSON.stringify(json);
    downlevelTo20(json);
    expect(JSON.stringify(json)).toBe(snapshot);
  });

  it("visible + animation -> KHR_node_visibility + KHR_animation_pointer", () => {
    const { json, items, featuresActive } = downlevelTo20(loadGltf("visible.gltf"));
    expect(featuresActive).toBe(true);
    expect(json.asset.version).toBe("2.0");
    expect(json.asset.minVersion).toBeUndefined();
    expect(json.nodes.every((n: any) => !("visible" in n))).toBe(true);
    expect(json.nodes[0].extensions.KHR_node_visibility).toEqual({ visible: false });
    expect(json.nodes[1].extensions).toBeUndefined(); // visible:true == default
    expect(json.nodes[3].extensions.KHR_node_visibility).toEqual({ visible: true }); // animation target
    expect(json.animations[0].channels[0].target).toEqual({
      path: "pointer",
      extensions: { KHR_animation_pointer: { pointer: "/nodes/3/extensions/KHR_node_visibility/visible" } }
    });
    expect(json.extensionsUsed).toEqual(expect.arrayContaining(["KHR_node_visibility", "KHR_animation_pointer"]));
    expect(codes(items)).toEqual(expect.arrayContaining(["visible", "visible-animation"]));
  });

  it("without minVersion 2.1, features are not converted", () => {
    const src = loadGltf("visible-no-minversion.gltf");
    const { json, featuresActive } = downlevelTo20(src);
    expect(featuresActive).toBe(false);
    expect(json.nodes[0].visible).toBe(false);
    expect(json.extensionsUsed).toBeUndefined();
    expect(json.asset.version).toBe("2.0");
  });

  it("emissiveStrength -> KHR_materials_emissive_strength", () => {
    const { json } = downlevelTo20(loadGltf("emissive-strength.gltf"));
    expect(json.materials[0].emissiveStrength).toBeUndefined();
    expect(json.materials[0].extensions.KHR_materials_emissive_strength).toEqual({ emissiveStrength: 5 });
    expect(json.materials[1].extensions).toBeUndefined();
    expect(json.extensionsUsed).toContain("KHR_materials_emissive_strength");
  });

  it("webp image -> EXT_texture_webp (required, no fallback)", () => {
    const { json } = downlevelTo20(loadGltf("webp.gltf"));
    expect(json.textures[0].source).toBeUndefined();
    expect(json.textures[0].extensions.EXT_texture_webp).toEqual({ source: 0 });
    expect(json.extensionsUsed).toContain("EXT_texture_webp");
    expect(json.extensionsRequired).toContain("EXT_texture_webp");
  });

  it("quantized attributes -> KHR_mesh_quantization; plain float meshes are left alone", () => {
    const q = downlevelTo20(loadGltf("quantized.gltf"));
    expect(q.json.extensionsUsed).toContain("KHR_mesh_quantization");
    expect(q.json.extensionsRequired).toContain("KHR_mesh_quantization");
    const plain = downlevelTo20(loadGltf("visible.gltf"));
    expect(plain.json.extensionsUsed).not.toContain("KHR_mesh_quantization");
  });

  it("reports sparse TEXCOORD/COLOR indices and other un-downlevelable constructs", () => {
    const sparse = downlevelTo20(loadGltf("sparse-texcoord.gltf"));
    expect(sparse.items.filter((i) => i.code === "sparse-indexed-attribute").map((i) => i.kind)).toEqual(["unsupported", "unsupported"]);
    const ext = downlevelTo20(loadGltf("external-assets/asset-a.gltf"));
    expect(ext.json.files).toBeDefined();
    expect(ext.items.filter((i) => i.code === "externalAsset")).toHaveLength(3);
    const shapes = downlevelTo20(loadGltf("shapes-bounding-volumes.gltf"));
    expect(codes(shapes.items)).toEqual(expect.arrayContaining(["shapes", "boundingVolume"]));
    expect(codes(downlevelTo20(loadGltf("multi-scene.gltf")).items)).toContain("multi-scene");
  });

  it("buffer.chunk: reported without a container, resolved to uris with one", () => {
    const c = loadGlb("glbv3-multichunk.glb");
    const bare = downlevelTo20(c.json);
    expect(bare.items.filter((i) => i.code === "buffer-chunk").every((i) => i.kind === "unsupported")).toBe(true);
    expect(bare.json.buffers[0].chunk).toBe(1);

    const withBytes = downlevelTo20(c.json, { container: c });
    expect(withBytes.bufferBytes.size).toBe(3);
    expect(withBytes.bufferBytes.get(0)!.length).toBe(36);
    expect(withBytes.json.buffers[0].chunk).toBe(1);

    const resolved = downlevelTo20(c.json, { container: c, bufferUri: (i, bytes) => `data:application/octet-stream;base64,${Buffer.from(bytes).toString("base64")}#${i}` });
    for (const b of resolved.json.buffers) {
      expect(b.chunk).toBeUndefined();
      expect(b.uri).toMatch(/^data:/);
    }
    expect(c.json.buffers[0].chunk).toBe(1); // input untouched
  });

  it("implicit buffer 0 resolves too", () => {
    const c = loadGlb("glbv3-basic.glb");
    const r = downlevelTo20(c.json, { container: c, bufferUri: (i) => `buf${i}.bin` });
    expect(r.json.buffers[0].uri).toBe("buf0.bin");
    expect(r.bufferBytes.get(0)!.length).toBe(c.json.buffers[0].byteLength);
  });
});

describe("convertGlbV3ToV2", () => {
  it("merges all referenced chunks into one BIN chunk with rewritten bufferViews", () => {
    const c = loadGlb("glbv3-multichunk.glb");
    const r = convertGlbV3ToV2(c);
    const v2 = parseContainer(r.bytes) as Glb;
    expect(v2.glbVersion).toBe(2);
    expect(v2.chunks.map((x) => x.type)).toEqual([0x4e4f534a, 0x004e4942]);
    expect(v2.json.buffers).toHaveLength(1);
    expect(v2.json.buffers[0].chunk).toBeUndefined();
    const bin = getBufferBytes(v2, 0)!;
    // every bufferView's bytes match the original source bytes
    c.json.bufferViews.forEach((bv: any, i: number) => {
      const src = getBufferBytes(c, bv.buffer)!.subarray(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength);
      const nv = v2.json.bufferViews[i];
      expect(nv.buffer).toBe(0);
      expect(Array.from(bin.subarray(nv.byteOffset, nv.byteOffset + nv.byteLength))).toEqual(Array.from(src));
    });
    expect(r.droppedChunks).toEqual([]);
  });

  it("reports unreferenced chunks, keeps URI buffers, and refuses unknown-encoding chunks", () => {
    const c = loadGlb("glbv3-unknown-encoding-unreferenced.glb");
    const r = convertGlbV3ToV2(c);
    expect(r.droppedChunks).toEqual([2]);
    const j = structuredClone(c.json);
    j.buffers.push({ byteLength: 4, uri: "ext.bin" });
    j.bufferViews = [{ buffer: 1, byteLength: 4 }];
    const r2 = convertGlbV3ToV2({ ...c, json: j });
    expect(r2.json.buffers.map((b: any) => b.uri)).toEqual([undefined, "ext.bin"]);
    expect(r2.json.bufferViews[0].buffer).toBe(1);

    expect(() => convertGlbV3ToV2(loadGlb("glbv3-unknown-encoding.glb"))).toThrow(/unknown chunk encoding/);
    expect(() => convertGlbV3ToV2({ kind: "gltf", jsonText: "{}", json: {} })).toThrow(/not a GLB/);
  });

  it("non-JSON-first GLBv3 converts to a conventional JSON-first GLBv2", () => {
    const v2 = parseContainer(convertGlbV3ToV2(loadGlb("glbv3-non-json-first.glb")).bytes) as Glb;
    expect(v2.jsonChunkIndex).toBe(0);
    expect(v2.chunks.length).toBe(2);
    expect(v2.binaryChunk).toBeDefined();
  });
});
