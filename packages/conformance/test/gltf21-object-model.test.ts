// glTF 2.1 Object Model additions (P1): kernel resolver/gating, validate-time
// diagnostics, `visible` animation channel -> host callback, and the
// determinism of the checked-in conformance/gltf21 suite.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  assetCapabilityVersion,
  canWritePointer,
  core21Active,
  core21PointerInfo,
  effectiveNodeVisible,
  isReadOnlyPointer,
  resolveCore21Pointer,
  validateGraphPointers
} from "@gltfi/kernel";
import { advanceTime, createRuntimeFromGlbFile, executeFlow } from "@gltfi/runtime/node";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const SUITE = path.join(ROOT, "conformance/gltf21/Tests/Interactivity/gltf21");
const glbPath = (name: string) => path.join(SUITE, name, "glTF-Binary", `${name}.glb`);

const doc = (asset: Record<string, string>) => ({
  asset,
  nodes: [{}, { visible: false, boundingVolume: { shape: 0, translation: [1, 2, 3] } }, { externalAsset: 0 }],
  materials: [{}, { emissiveStrength: 3 }],
  shapes: [{ type: "box", box: { size: [2, 2, 2] } }, { type: "plane", plane: { sizeX: 4 } }, { type: "sphere" }],
  files: [{ uri: "x.gltf" }],
  externalAssets: [{ file: 0 }]
});

describe("glTF 2.1 core pointers (kernel)", () => {
  it("gates on asset.minVersion >= 2.1 only", () => {
    expect(core21Active(doc({ version: "2.1", minVersion: "2.1" }))).toBe(true);
    expect(core21Active(doc({ version: "2.1", minVersion: "2.10" }))).toBe(true);
    expect(core21Active(doc({ version: "2.1" }))).toBe(false);
    expect(core21Active(doc({ version: "2.0", minVersion: "2.0" }))).toBe(false);
    const off = doc({ version: "2.1" });
    expect(resolveCore21Pointer(off, "/nodes/1/visible")?.isValid).toBe(false);
    expect(resolveCore21Pointer(off, "/materials/1/emissiveStrength")?.isValid).toBe(false);
    // structural pointers are not gated on minVersion
    expect(resolveCore21Pointer(off, "/shapes.length")?.isValid).toBe(true);
    expect(resolveCore21Pointer(off, "/nodes/1/boundingVolume/translation")?.value).toEqual([1, 2, 3]);
    expect(resolveCore21Pointer(off, "/shapes/0/box/size")?.isValid).toBe(true);
    expect(resolveCore21Pointer(off, "/nodes/2/externalAsset")?.value).toBe("/externalAssets/0");
    // absent array behaves like the generic `/x.length` path: invalid
    expect(resolveCore21Pointer({ asset: { version: "2.1" } }, "/shapes.length")?.isValid).toBe(false);
    expect(resolveCore21Pointer(off, "/nodes/0/extensions/KHR_node_visibility/visible")).toBeNull();
  });

  it("resolves defaults, explicit values and types", () => {
    const g = doc({ version: "2.1", minVersion: "2.1" });
    const r = (p: string) => resolveCore21Pointer(g, p)!;
    expect(r("/nodes/0/visible")).toMatchObject({ type: "bool", value: true, isValid: true, readOnly: false });
    expect(r("/nodes/1/visible").value).toBe(false);
    expect(r("/nodes/1/boundingVolume/translation").value).toEqual([1, 2, 3]);
    expect(r("/nodes/1/boundingVolume/rotation").value).toEqual([0, 0, 0, 1]);
    expect(r("/nodes/1/boundingVolume/scale").value).toEqual([1, 1, 1]);
    expect(r("/nodes/0/boundingVolume/scale").isValid).toBe(false);
    expect(r("/materials/0/emissiveStrength").value).toBe(1);
    expect(r("/materials/1/emissiveStrength").value).toBe(3);
    expect(r("/shapes/0/box/size").value).toEqual([2, 2, 2]);
    expect(r("/shapes/2/sphere/radius").value).toBe(0.5);
    expect(r("/shapes/1/plane/sizeX").value).toBe(4);
    expect(r("/shapes/1/plane/sizeZ").isValid).toBe(false);
    expect(r("/shapes/2/box/size").isValid).toBe(false);
    expect(r("/shapes.length")).toMatchObject({ type: "int", value: 3, readOnly: true });
    expect(r("/files.length").value).toBe(1);
    expect(r("/externalAssets/0/file")).toMatchObject({ type: "ref", value: "/files/0", readOnly: true });
    expect(r("/nodes/2/externalAsset").value).toBe("/externalAssets/0");
    expect(r("/nodes/0/externalAsset").value).toBe("");
    expect(r("/shapes/9").isValid).toBe(false);
  });

  it("read-only + strict-type write rules", () => {
    const g = doc({ version: "2.1", minVersion: "2.1" });
    const resolve = (p: string) => resolveCore21Pointer(g, p) ?? { value: undefined, isValid: false };
    expect(isReadOnlyPointer("/shapes.length")).toBe(true);
    expect(isReadOnlyPointer("/nodes/0/externalAsset")).toBe(true);
    expect(isReadOnlyPointer("/nodes/0/visible")).toBe(false);
    expect(canWritePointer("/nodes/0/visible", "bool", resolve)).toBe(true);
    expect(canWritePointer("/nodes/0/visible", "float", resolve)).toBe(false);
    expect(canWritePointer("/shapes/1/plane/sizeZ", "float", resolve)).toBe(false);
    expect(canWritePointer("/shapes.length", "int", resolve)).toBe(false);
    expect(core21PointerInfo("/nodes/3/boundingVolume/rotation")).toEqual({ type: "float4", readOnly: false, gated: false });
    expect(core21PointerInfo("/nodes/3/translation")).toBeNull();
  });

  it("asset version pointers are min(asset.version, 2.1)", () => {
    expect(assetCapabilityVersion(doc({ version: "2.1", minVersion: "2.1" }))).toEqual({ major: 2, minor: 1 });
    expect(assetCapabilityVersion(doc({ version: "2.1" }))).toEqual({ major: 2, minor: 1 });
    expect(assetCapabilityVersion(doc({ version: "2.1", minVersion: "2.0" }))).toEqual({ major: 2, minor: 1 });
    expect(assetCapabilityVersion(doc({ version: "2.0" }))).toEqual({ major: 2, minor: 0 });
    expect(assetCapabilityVersion(doc({ version: "2.0", minVersion: "2.1" }))).toEqual({ major: 2, minor: 0 });
    expect(assetCapabilityVersion(doc({ version: "2.5" }))).toEqual({ major: 2, minor: 1 });
    expect(assetCapabilityVersion(doc({ version: "3.0" }))).toEqual({ major: 2, minor: 1 });
    expect(assetCapabilityVersion(doc({ version: "1.0" }))).toEqual({ major: 2, minor: 0 });
    expect(assetCapabilityVersion(doc({ version: "bogus" }))).toEqual({ major: 2, minor: 0 });
    expect(assetCapabilityVersion({})).toEqual({ major: 2, minor: 0 });
  });

  it("effective visibility is core && extension", () => {
    const g = {
      asset: { version: "2.1", minVersion: "2.1" },
      nodes: [{ visible: true }, { visible: false }, { extensions: { KHR_node_visibility: { visible: false } } }, {}]
    };
    expect([0, 1, 2, 3].map((i) => effectiveNodeVisible(g, i))).toEqual([true, false, false, true]);
    // below 2.1 the core flag is ignored
    expect(effectiveNodeVisible({ asset: { version: "2.0" }, nodes: [{ visible: false }] }, 0)).toBe(true);
  });
});

describe("validateGraphPointers", () => {
  const graph = (pointer: string, sig: string, op = "pointer/get") => ({
    types: [{ signature: "bool" }, { signature: "float" }],
    declarations: [{ op }],
    nodes: [{ declaration: 0, configuration: { pointer: { value: [pointer] }, type: { value: [sig === "bool" ? 0 : 1] } } }]
  });
  it("warns (not errors) when the asset is below 2.1", () => {
    const d = validateGraphPointers(graph("/nodes/[n]/visible", "bool"), { asset: { version: "2.0" } });
    expect(d.map((x) => [x.severity, x.code])).toEqual([["warning", "GV170"]]);
    expect(validateGraphPointers(graph("/nodes/[n]/visible", "bool"), { asset: { version: "2.1", minVersion: "2.1" } })).toEqual([]);
    // structural pointers are never gated, so no warning
    expect(validateGraphPointers(graph("/shapes/[n]/sphere/radius", "float"), { asset: { version: "2.0" } })).toEqual([]);
  });
  it("reports a type mismatch as an error and read-only writes as a warning", () => {
    const active = { asset: { version: "2.1", minVersion: "2.1" } };
    const mismatch = validateGraphPointers(graph("/nodes/[n]/visible", "float"), active);
    expect(mismatch.map((x) => [x.severity, x.code])).toEqual([["error", "GV171"]]);
    const ro = validateGraphPointers(graph("/shapes.length", "float", "pointer/set"), active);
    expect(ro.map((x) => x.code).sort()).toEqual(["GV171", "GV172"]);
    expect(validateGraphPointers(graph("/nodes/[n]/translation", "float"), active)).toEqual([]);
  });
});

describe("`visible` animation channel", () => {
  it("writes node.visible and notifies the host with a real boolean", () => {
    const runtime = createRuntimeFromGlbFile(glbPath("animation_visible"));
    const calls: Array<{ pointer: string; value: unknown }> = [];
    runtime.onPointerSet = (pointer, value) => calls.push({ pointer, value });
    runtime.graph.nodes.forEach((n, i) => {
      if (runtime.graph.declarations[n.declaration]?.op === "event/onStart") executeFlow(runtime, i);
    });
    for (let i = 0; i < 90; i += 1) advanceTime(runtime, 1 / 60);
    const writes = calls.filter((c) => c.pointer === "/nodes/0/visible");
    expect(writes.length).toBeGreaterThan(0);
    expect(writes.every((w) => typeof w.value === "boolean")).toBe(true);
    expect(writes.at(-1)?.value).toBe(false);
    expect((runtime.gltf as { nodes: Array<{ visible?: boolean }> }).nodes[0].visible).toBe(false);
  });

  it("is ignored when the asset is below 2.1", () => {
    const runtime = createRuntimeFromGlbFile(glbPath("animation_visible_gated"));
    const calls: unknown[] = [];
    runtime.onPointerSet = (pointer) => calls.push(pointer);
    runtime.graph.nodes.forEach((n, i) => {
      if (runtime.graph.declarations[n.declaration]?.op === "event/onStart") executeFlow(runtime, i);
    });
    for (let i = 0; i < 90; i += 1) advanceTime(runtime, 1 / 60);
    expect(calls).toEqual([]);
    expect((runtime.gltf as { nodes: Array<{ visible?: boolean }> }).nodes[0].visible).toBeUndefined();
  });
});

describe("conformance/gltf21 generator", () => {
  it("checked-in suite is byte-identical to a fresh generation", () => {
    expect(fs.existsSync(SUITE)).toBe(true);
    const r = spawnSync("node", [path.join(ROOT, "scripts/gen-gltf21-conformance.mjs"), "--check"], { encoding: "utf8" });
    expect(r.status, r.stderr).toBe(0);
  });
});

describe("conformance/gltf21 assets are structurally valid glTF 2.1", () => {
  it("validateGltf21 reports no errors for any suite asset", async () => {
    const { parseContainer, validateGltf21 } = await import("@gltfi/gltf");
    const dir = path.join(ROOT, "conformance/gltf21");
    const glbs = (fs.readdirSync(dir, { recursive: true }) as string[]).filter((f) => f.endsWith(".glb"));
    expect(glbs.length).toBeGreaterThan(0);
    for (const f of glbs) {
      const c = parseContainer(new Uint8Array(fs.readFileSync(path.join(dir, f))));
      const errors = validateGltf21(c.json, c).filter((d) => d.severity === "error");
      expect(errors, f).toEqual([]);
    }
  });
});
