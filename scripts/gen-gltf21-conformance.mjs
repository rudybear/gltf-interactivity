#!/usr/bin/env node
// Deterministic generator for the glTF 2.1 KHR_interactivity conformance
// suite in conformance/gltf21/Tests/Interactivity/ (same layout and judge
// protocol as the Khronos corpus: test-index.json + <name>/glTF-Binary/*.glb +
// <name>/test-Json/*.json; every sub-test is a bool "HasPassed" graph
// variable the graph computes itself). See docs/design/gltf-2.1.md (P1).
//
//   node scripts/gen-gltf21-conformance.mjs            write the suite
//   node scripts/gen-gltf21-conformance.mjs --check    exit 1 if checked-in files differ
//
// Run the suite with `pnpm conf:gltf21` (interpreter + every compiled runtime).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "conformance/gltf21/Tests/Interactivity");
const check = process.argv.includes("--check");

// ---------------------------------------------------------------------------
// GLB writer (v2, deterministic)
// ---------------------------------------------------------------------------
const enc = new TextEncoder();
function pad(bytes, fill) {
  const r = bytes.length % 4;
  if (r === 0) return bytes;
  const out = new Uint8Array(bytes.length + 4 - r);
  out.set(bytes);
  out.fill(fill, bytes.length);
  return out;
}
function glb(json, bin) {
  const chunks = [{ type: 0x4e4f534a, bytes: pad(enc.encode(JSON.stringify(json)), 0x20) }];
  if (bin) chunks.push({ type: 0x004e4942, bytes: pad(bin, 0) });
  const total = 12 + chunks.reduce((n, c) => n + 8 + c.bytes.length, 0);
  const out = new Uint8Array(total);
  const v = new DataView(out.buffer);
  v.setUint32(0, 0x46546c67, true);
  v.setUint32(4, 2, true);
  v.setUint32(8, total, true);
  let o = 12;
  for (const c of chunks) {
    v.setUint32(o, c.bytes.length, true);
    v.setUint32(o + 4, c.type, true);
    out.set(c.bytes, o + 8);
    o += 8 + c.bytes.length;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Graph builder
// ---------------------------------------------------------------------------
class Graph {
  constructor() {
    this.types = [];
    this.decls = [];
    this.nodes = [];
    this.vars = [];
    this.tails = [];
    this.subTests = [];
  }
  type(sig) {
    let i = this.types.findIndex((t) => t.signature === sig);
    if (i < 0) {
      this.types.push({ signature: sig });
      i = this.types.length - 1;
    }
    return i;
  }
  decl(op) {
    let i = this.decls.findIndex((d) => d.op === op);
    if (i < 0) {
      this.decls.push({ op });
      i = this.decls.length - 1;
    }
    return i;
  }
  lit(sig, value) {
    return { type: this.type(sig), value: Array.isArray(value) ? value : [value] };
  }
  out(node, socket = "value") {
    return { node, socket };
  }
  node(op, { config, values, flows } = {}) {
    const n = { declaration: this.decl(op) };
    if (config) n.configuration = Object.fromEntries(Object.entries(config).map(([k, v]) => [k, { value: Array.isArray(v) ? v : [v] }]));
    if (values && Object.keys(values).length > 0) n.values = values;
    if (flows) n.flows = flows;
    this.nodes.push(n);
    return this.nodes.length - 1;
  }
  variable(name, sig, value) {
    this.vars.push({ type: this.type(sig), name, value: Array.isArray(value) ? value : [value] });
    return this.vars.length - 1;
  }
  // --- flow chain -----------------------------------------------------------
  link(from, to) {
    this.nodes[from.node].flows ??= {};
    this.nodes[from.node].flows[from.socket] = { node: to, socket: "in" };
  }
  push(node) {
    for (const t of this.tails) this.link(t, node);
    this.tails = [{ node, socket: "out" }];
  }
  // --- expressions ----------------------------------------------------------
  get(pointer, sig, params = {}) {
    return this.node("pointer/get", { config: { pointer, type: this.type(sig) }, values: params });
  }
  bin(op, a, b) {
    return this.out(this.node(op, { values: { a, b } }));
  }
  and(parts) {
    return parts.reduce((acc, p) => this.bin("math/and", acc, p));
  }
  not(a) {
    return this.out(this.node("math/not", { values: { a } }));
  }
  near(a, expected) {
    const d = this.out(this.node("math/abs", { values: { a: this.bin("math/sub", a, this.lit("float", expected)) } }));
    return this.bin("math/lt", d, this.lit("float", 1e-4));
  }
  valueIs(getNode, sig, expected) {
    const v = this.out(getNode);
    if (sig === "bool") return this.bin("math/eq", v, this.lit("bool", expected));
    if (sig === "int") return this.bin("math/eq", v, this.lit("int", expected));
    if (sig === "float") return this.near(v, expected);
    const op = sig === "float3" ? "math/extract3" : "math/extract4";
    const ext = this.node(op, { values: { a: v } });
    return this.and(expected.map((e, i) => this.near(this.out(ext, String(i)), e)));
  }
  // --- tests ----------------------------------------------------------------
  pass(name, expr) {
    const id = this.variable(`HasPassed_${name}`, "bool", false);
    this.push(this.node("variable/set", { config: { variables: [id] }, values: { [id]: expr } }));
    this.subTests.push({ name, resultVarId: id, successResultVarId: id, resultVarType: "bool", expectedResultValue: [true] });
  }
  // pointer/get check; expect = { valid: false } | { valid: true, value }
  checkGet(name, pointer, sig, expect, params = {}) {
    const g = this.get(pointer, sig, params);
    if (!expect.valid) return this.pass(name, this.not(this.out(g, "isValid")));
    if (sig === "ref") return this.pass(name, this.out(g, "isValid"));
    this.pass(name, this.and([this.out(g, "isValid"), this.valueIs(g, sig, expect.value)]));
  }
  // pointer/get chained refs: each step feeds the previous ref into a `{x}` template parameter.
  checkRefChain(name, steps, expectValid) {
    let prev = null;
    const valids = [];
    for (const s of steps) {
      const g = this.get(s.pointer, "ref", prev === null ? s.params ?? {} : { [s.param]: this.out(prev) });
      valids.push(this.out(g, "isValid"));
      prev = g;
    }
    this.pass(name, expectValid ? this.and(valids) : this.not(valids[valids.length - 1]));
  }
  // pointer/set; `then` = optional follow-up get check { pointer, sig, value }
  checkSet(name, pointer, sig, value, { expectErr = false, then, params = {} } = {}) {
    const errVar = this.variable(`ErrFlag_${name}`, "bool", false);
    const set = this.node("pointer/set", { config: { pointer, type: this.type(sig) }, values: { value: this.lit(sig, value), ...params } });
    this.push(set);
    const setErr = this.node("variable/set", { config: { variables: [errVar] }, values: { [errVar]: this.lit("bool", true) } });
    this.link({ node: set, socket: "err" }, setErr);
    this.tails.push({ node: setErr, socket: "out" });
    const errFlag = this.out(this.node("variable/get", { config: { variable: errVar } }));
    const parts = [expectErr ? errFlag : this.not(errFlag)];
    if (then) {
      const g = this.get(then.pointer, then.sig, then.params ?? params);
      parts.push(this.out(g, "isValid"), this.valueIs(g, then.sig, then.value));
    }
    this.pass(name, this.and(parts));
  }
  // pointer/interpolate; verifies `then` on `done`, or the err flow when expectErr
  checkInterp(name, pointer, sig, value, { expectErr = false, then, duration = 0.5, params = {} } = {}) {
    const id = this.variable(`HasPassed_${name}`, "bool", false);
    this.subTests.push({ name, resultVarId: id, successResultVarId: id, resultVarType: "bool", expectedResultValue: [true] });
    const interp = this.node("pointer/interpolate", {
      config: { pointer, type: this.type(sig) },
      values: { value: this.lit(sig, value), duration: this.lit("float", duration), p1: this.lit("float2", [0, 0]), p2: this.lit("float2", [1, 1]), ...params }
    });
    this.push(interp);
    const finish = (expr) => this.node("variable/set", { config: { variables: [id] }, values: { [id]: expr } });
    if (expectErr) {
      const errSet = finish(this.lit("bool", true));
      this.link({ node: interp, socket: "err" }, errSet);
      this.tails.push({ node: errSet, socket: "out" }); // err path rejoins the chain
    } else {
      const g = this.get(pointer, sig, params);
      this.link({ node: interp, socket: "done" }, finish(this.and([this.out(g, "isValid"), this.valueIs(g, sig, then ?? value)])));
    }
  }
  build(startNode, expectedDuration) {
    const events = [{ id: "test/onStart", name: "test/onStart", values: { expectedDuration: { type: this.type("float"), value: [expectedDuration] } } }];
    return { types: this.types, declarations: this.decls, variables: this.vars, events, nodes: this.nodes };
  }
}

// Builds a graph: `body(g)` registers tests after the implicit event/onStart.
function makeGraph(body, expectedDuration = 1) {
  const g = new Graph();
  const start = g.node("event/onStart");
  g.tails = [{ node: start, socket: "out" }];
  body(g);
  return { graph: g.build(start, expectedDuration), subTests: g.subTests };
}

// ---------------------------------------------------------------------------
// Scene data shared by the pointer assets (glTF 2.1 core structures)
// ---------------------------------------------------------------------------
function sceneData() {
  return {
    scene: 0,
    scenes: [{ nodes: [0, 1, 2, 3, 4] }],
    nodes: [
      { name: "plain" }, // 0: no visible, no boundingVolume
      { name: "hidden", visible: false, boundingVolume: { shape: 0 } }, // 1: core visible=false, boundingVolume (TRS defaults)
      { name: "bv", boundingVolume: { shape: 0, translation: [1, 2, 3] } }, // 2
      { name: "ext", externalAsset: 1 }, // 3
      { name: "extvis", extensions: { KHR_node_visibility: { visible: false } } } // 4: extension hides, core default true
    ],
    materials: [{ name: "m0" }, { name: "m1", emissiveStrength: 2.5, extensions: { KHR_materials_emissive_strength: { emissiveStrength: 7 } } }],
    shapes: [
      { type: "box", box: { size: [2, 3, 4] } },
      { type: "sphere" },
      { type: "capsule", capsule: { height: 3 } },
      { type: "cylinder" },
      { type: "plane", plane: { sizeX: 5 } }
    ],
    files: [{ uri: "a.gltf", mimeType: "model/gltf+json" }, { uri: "b.gltf", mimeType: "model/gltf+json" }, { uri: "c.glb", mimeType: "model/gltf-binary" }],
    externalAssets: [{ file: 0 }, { file: 2 }]
  };
}

function assetJson(assetHeader, extra = {}) {
  return {
    asset: { generator: "gltf-interactivity gen-gltf21-conformance", ...assetHeader },
    extensionsUsed: ["KHR_interactivity", "KHR_node_visibility", "KHR_materials_emissive_strength"],
    ...sceneData(),
    ...extra
  };
}
const A21 = { version: "2.1", minVersion: "2.1" };

// ---------------------------------------------------------------------------
// Test graphs
// ---------------------------------------------------------------------------
const N = (v) => ({ nodeIndex: v });

function getsGraph() {
  return makeGraph((g) => {
    const I = (v) => g.lit("int", v);
    g.checkGet("asset/majorVersion", "/extensions/KHR_interactivity/asset/majorVersion", "int", { valid: true, value: 2 });
    g.checkGet("asset/minorVersion is 1", "/extensions/KHR_interactivity/asset/minorVersion", "int", { valid: true, value: 1 });
    g.checkGet("node visible default", "/nodes/[nodeIndex]/visible", "bool", { valid: true, value: true }, { nodeIndex: I(0) });
    g.checkGet("node visible false", "/nodes/[nodeIndex]/visible", "bool", { valid: true, value: false }, { nodeIndex: I(1) });
    g.checkGet("node visible out of range", "/nodes/[nodeIndex]/visible", "bool", { valid: false }, { nodeIndex: I(99) });
    g.checkGet("node visible read as int", "/nodes/[nodeIndex]/visible", "int", { valid: false }, { nodeIndex: I(0) });
    g.checkGet("ext visible independent of core", "/nodes/[nodeIndex]/visible", "bool", { valid: true, value: true }, { nodeIndex: I(4) });
    g.checkGet("ext visible still readable", "/nodes/[nodeIndex]/extensions/KHR_node_visibility/visible", "bool", { valid: true, value: false }, { nodeIndex: I(4) });
    g.checkGet("emissiveStrength default", "/materials/[m]/emissiveStrength", "float", { valid: true, value: 1 }, { m: I(0) });
    g.checkGet("emissiveStrength explicit", "/materials/[m]/emissiveStrength", "float", { valid: true, value: 2.5 }, { m: I(1) });
    g.checkGet("emissiveStrength extension pointer", "/materials/[m]/extensions/KHR_materials_emissive_strength/emissiveStrength", "float", { valid: true, value: 7 }, { m: I(1) });
    g.checkGet("boundingVolume translation", "/nodes/[nodeIndex]/boundingVolume/translation", "float3", { valid: true, value: [1, 2, 3] }, { nodeIndex: I(2) });
    g.checkGet("boundingVolume translation default", "/nodes/[nodeIndex]/boundingVolume/translation", "float3", { valid: true, value: [0, 0, 0] }, { nodeIndex: I(1) });
    g.checkGet("boundingVolume rotation default", "/nodes/[nodeIndex]/boundingVolume/rotation", "float4", { valid: true, value: [0, 0, 0, 1] }, { nodeIndex: I(1) });
    g.checkGet("boundingVolume scale default", "/nodes/[nodeIndex]/boundingVolume/scale", "float3", { valid: true, value: [1, 1, 1] }, { nodeIndex: I(2) });
    g.checkGet("boundingVolume absent", "/nodes/[nodeIndex]/boundingVolume/scale", "float3", { valid: false }, { nodeIndex: I(0) });
    g.checkGet("boundingVolume rotation as float3", "/nodes/[nodeIndex]/boundingVolume/rotation", "float3", { valid: false }, { nodeIndex: I(1) });
    g.checkGet("box size", "/shapes/[s]/box/size", "float3", { valid: true, value: [2, 3, 4] }, { s: I(0) });
    g.checkGet("sphere radius default", "/shapes/[s]/sphere/radius", "float", { valid: true, value: 0.5 }, { s: I(1) });
    g.checkGet("capsule height", "/shapes/[s]/capsule/height", "float", { valid: true, value: 3 }, { s: I(2) });
    g.checkGet("capsule radiusTop default", "/shapes/[s]/capsule/radiusTop", "float", { valid: true, value: 0.5 }, { s: I(2) });
    g.checkGet("cylinder height default", "/shapes/[s]/cylinder/height", "float", { valid: true, value: 2 }, { s: I(3) });
    g.checkGet("cylinder radiusBottom default", "/shapes/[s]/cylinder/radiusBottom", "float", { valid: true, value: 0.5 }, { s: I(3) });
    g.checkGet("plane sizeX", "/shapes/[s]/plane/sizeX", "float", { valid: true, value: 5 }, { s: I(4) });
    g.checkGet("plane sizeZ has no default", "/shapes/[s]/plane/sizeZ", "float", { valid: false }, { s: I(4) });
    g.checkGet("shape type mismatch", "/shapes/[s]/box/size", "float3", { valid: false }, { s: I(1) });
    g.checkGet("shapes.length", "/shapes.length", "int", { valid: true, value: 5 });
    g.checkGet("files.length", "/files.length", "int", { valid: true, value: 3 });
    g.checkGet("externalAssets.length", "/externalAssets.length", "int", { valid: true, value: 2 });
    g.checkGet("length read as float", "/shapes.length", "float", { valid: false });
    g.checkRefChain("node externalAsset -> file ref chain", [
      { pointer: "/nodes/[nodeIndex]/externalAsset", params: { nodeIndex: I(3) } },
      { pointer: "/externalAssets/{ea}/file", param: "ea" },
      { pointer: "/files/{f}", param: "f" }
    ], true);
    g.checkRefChain("node without externalAsset is a null ref", [
      { pointer: "/nodes/[nodeIndex]/externalAsset", params: { nodeIndex: I(0) } },
      { pointer: "/externalAssets/{ea}/file", param: "ea" }
    ], false);
    g.checkGet("shape ref", "/shapes/[s]", "ref", { valid: true, value: null }, { s: I(4) });
    g.checkGet("shape ref out of range", "/shapes/[s]", "ref", { valid: false }, { s: I(9) });
    g.checkGet("file ref", "/files/[f]", "ref", { valid: true, value: null }, { f: I(2) });
    g.checkGet("externalAsset ref", "/externalAssets/[e]", "ref", { valid: true, value: null }, { e: I(1) });
  });
}

function setsGraph() {
  return makeGraph((g) => {
    const I = (v) => g.lit("int", v);
    g.checkSet("set node visible", "/nodes/[nodeIndex]/visible", "bool", false, { params: N(I(0)), then: { pointer: "/nodes/[nodeIndex]/visible", sig: "bool", value: false } });
    g.checkSet("set emissiveStrength", "/materials/[m]/emissiveStrength", "float", 4, { params: { m: I(0) }, then: { pointer: "/materials/[m]/emissiveStrength", sig: "float", value: 4 } });
    g.checkSet("set boundingVolume translation", "/nodes/[nodeIndex]/boundingVolume/translation", "float3", [4, 5, 6], { params: N(I(1)), then: { pointer: "/nodes/[nodeIndex]/boundingVolume/translation", sig: "float3", value: [4, 5, 6] } });
    g.checkSet("set boundingVolume rotation", "/nodes/[nodeIndex]/boundingVolume/rotation", "float4", [0, 1, 0, 0], { params: N(I(1)), then: { pointer: "/nodes/[nodeIndex]/boundingVolume/rotation", sig: "float4", value: [0, 1, 0, 0] } });
    g.checkSet("set boundingVolume scale", "/nodes/[nodeIndex]/boundingVolume/scale", "float3", [2, 2, 2], { params: N(I(2)), then: { pointer: "/nodes/[nodeIndex]/boundingVolume/scale", sig: "float3", value: [2, 2, 2] } });
    g.checkSet("set box size", "/shapes/[s]/box/size", "float3", [5, 6, 7], { params: { s: I(0) }, then: { pointer: "/shapes/[s]/box/size", sig: "float3", value: [5, 6, 7] } });
    g.checkSet("set sphere radius (property absent)", "/shapes/[s]/sphere/radius", "float", 2, { params: { s: I(1) }, then: { pointer: "/shapes/[s]/sphere/radius", sig: "float", value: 2 } });
    g.checkSet("set plane sizeX", "/shapes/[s]/plane/sizeX", "float", 9, { params: { s: I(4) }, then: { pointer: "/shapes/[s]/plane/sizeX", sig: "float", value: 9 } });
    g.checkSet("err: plane sizeZ absent", "/shapes/[s]/plane/sizeZ", "float", 3, { params: { s: I(4) }, expectErr: true });
    g.checkSet("err: no boundingVolume", "/nodes/[nodeIndex]/boundingVolume/translation", "float3", [1, 1, 1], { params: N(I(0)), expectErr: true });
    g.checkSet("err: read-only shapes.length", "/shapes.length", "int", 3, { expectErr: true });
    g.checkSet("err: read-only node externalAsset ref", "/nodes/[nodeIndex]/externalAsset", "ref", "/externalAssets/0", { params: N(I(3)), expectErr: true });
    g.checkSet("err: type mismatch visible float", "/nodes/[nodeIndex]/visible", "float", 1, { params: N(I(0)), expectErr: true });
    g.checkSet("err: shape type mismatch", "/shapes/[s]/sphere/radius", "float", 1, { params: { s: I(0) }, expectErr: true });
    g.checkSet("err: node out of range", "/nodes/[nodeIndex]/visible", "bool", true, { params: N(I(99)), expectErr: true });
    g.checkInterp("interpolate emissiveStrength", "/materials/[m]/emissiveStrength", "float", 3, { params: { m: I(1) } });
    g.checkInterp("interpolate boundingVolume scale", "/nodes/[nodeIndex]/boundingVolume/scale", "float3", [3, 3, 3], { params: N(I(1)) });
    g.checkInterp("interpolate boundingVolume rotation", "/nodes/[nodeIndex]/boundingVolume/rotation", "float4", [0, 0, 1, 0], { params: N(I(1)) });
    g.checkInterp("err: interpolate bool visible with float type", "/nodes/[nodeIndex]/visible", "float", 1, { expectErr: true, params: N(I(0)) });
    g.checkInterp("err: interpolate read-only length", "/files.length", "float", 1, { expectErr: true });
  }, 1);
}

// Without minVersion >= 2.1 only the promoted core properties (`visible`,
// `emissiveStrength`) are gated; the structural 2.1 pointers (boundingVolume,
// shapes, files, externalAssets) resolve whenever the JSON exists. The asset
// version pointers are min(asset.version, 2.1), independent of minVersion.
function gatingGraph(expectMinor) {
  return makeGraph((g) => {
    const I = (v) => g.lit("int", v);
    g.checkGet("asset/majorVersion", "/extensions/KHR_interactivity/asset/majorVersion", "int", { valid: true, value: 2 });
    g.checkGet(`asset/minorVersion is ${expectMinor}`, "/extensions/KHR_interactivity/asset/minorVersion", "int", { valid: true, value: expectMinor });
    g.checkGet("gated: node visible", "/nodes/[nodeIndex]/visible", "bool", { valid: false }, { nodeIndex: I(1) });
    g.checkGet("gated: emissiveStrength", "/materials/[m]/emissiveStrength", "float", { valid: false }, { m: I(1) });
    g.checkGet("ungated: boundingVolume translation", "/nodes/[nodeIndex]/boundingVolume/translation", "float3", { valid: true, value: [1, 2, 3] }, { nodeIndex: I(2) });
    g.checkGet("ungated: boundingVolume rotation default", "/nodes/[nodeIndex]/boundingVolume/rotation", "float4", { valid: true, value: [0, 0, 0, 1] }, { nodeIndex: I(2) });
    g.checkGet("ungated: box size", "/shapes/[s]/box/size", "float3", { valid: true, value: [2, 3, 4] }, { s: I(0) });
    g.checkGet("ungated: sphere radius default", "/shapes/[s]/sphere/radius", "float", { valid: true, value: 0.5 }, { s: I(1) });
    g.checkGet("ungated: shapes.length", "/shapes.length", "int", { valid: true, value: 5 });
    g.checkGet("ungated: files.length", "/files.length", "int", { valid: true, value: 3 });
    g.checkGet("ungated: externalAssets.length", "/externalAssets.length", "int", { valid: true, value: 2 });
    g.checkGet("ungated: shape ref", "/shapes/[s]", "ref", { valid: true, value: null }, { s: I(0) });
    g.checkRefChain("ungated: node externalAsset -> file ref chain", [
      { pointer: "/nodes/[nodeIndex]/externalAsset", params: { nodeIndex: I(3) } },
      { pointer: "/externalAssets/{ea}/file", param: "ea" },
      { pointer: "/files/{f}", param: "f" }
    ], true);
    g.checkGet("extension emissive pointer still works", "/materials/[m]/extensions/KHR_materials_emissive_strength/emissiveStrength", "float", { valid: true, value: 7 }, { m: I(1) });
    g.checkGet("extension visibility pointer still works", "/nodes/[nodeIndex]/extensions/KHR_node_visibility/visible", "bool", { valid: true, value: false }, { nodeIndex: I(4) });
    g.checkSet("gated: set node visible errs", "/nodes/[nodeIndex]/visible", "bool", false, { params: N(I(0)), expectErr: true });
    g.checkSet("gated: set emissiveStrength errs", "/materials/[m]/emissiveStrength", "float", 2, { params: { m: I(0) }, expectErr: true });
    g.checkSet("ungated: set box size", "/shapes/[s]/box/size", "float3", [1, 1, 1], { params: { s: I(0) }, then: { pointer: "/shapes/[s]/box/size", sig: "float3", value: [1, 1, 1] } });
    g.checkSet("ungated: set boundingVolume translation", "/nodes/[nodeIndex]/boundingVolume/translation", "float3", [7, 8, 9], { params: N(I(2)), then: { pointer: "/nodes/[nodeIndex]/boundingVolume/translation", sig: "float3", value: [7, 8, 9] } });
    g.checkInterp("gated: interpolate emissiveStrength errs", "/materials/[m]/emissiveStrength", "float", 3, { expectErr: true, params: { m: I(1) } });
  });
}

// `*.length` of an absent array behaves like the generic path (e.g.
// `/animations.length`): invalid. Present arrays give their length.
function absentLengthGraph() {
  return makeGraph((g) => {
    g.checkGet("/shapes.length absent", "/shapes.length", "int", { valid: false });
    g.checkGet("/files.length absent", "/files.length", "int", { valid: false });
    g.checkGet("/externalAssets.length absent", "/externalAssets.length", "int", { valid: false });
    // ObjectModel.adoc: every `*.length` of an absent core array is valid and 0.
    g.checkGet("/animations.length absent (generic path)", "/animations.length", "int", { valid: true, value: 0 });
    g.checkGet("/nodes.length present", "/nodes.length", "int", { valid: true, value: 1 });
  });
}

// Animation with a `visible` channel (STEP, SCALAR uint8): keys at t=0,1,2
// with outputs 1,0,1. Node 0 starts visible; at t~0.5 the sample is still
// true, at t~1.2 it is false. Gated off (asset below 2.1) the channel is
// ignored (the animation still runs to completion).
function animationGraph(active) {
  return makeGraph((g) => {
    const I = (v) => g.lit("int", v);
    const animRef = g.get("/animations/[a]", "ref", { a: I(0) });
    const startNode = g.node("animation/start", {
      values: { animation: g.out(animRef), startTime: g.lit("float", 0), endTime: g.lit("float", 1.5), speed: g.lit("float", 1) }
    });
    g.push(startNode);
    const doneId = g.variable("HasPassed_animation completes", "bool", false);
    g.subTests.push({ name: "animation completes", resultVarId: doneId, successResultVarId: doneId, resultVarType: "bool", expectedResultValue: [true] });
    const delayCheck = (name, seconds, expected) => {
      const id = g.variable(`HasPassed_${name}`, "bool", false);
      g.subTests.push({ name, resultVarId: id, successResultVarId: id, resultVarType: "bool", expectedResultValue: [true] });
      const delay = g.node("flow/setDelay", { values: { duration: g.lit("float", seconds) } });
      g.link({ node: startNode, socket: "out" }, delay);
      const got = g.get("/nodes/[nodeIndex]/visible", "bool", { nodeIndex: I(0) });
      const expr = active ? g.and([g.out(got, "isValid"), g.bin("math/eq", g.out(got), g.lit("bool", expected))]) : g.not(g.out(got, "isValid"));
      const setNode = g.node("variable/set", { config: { variables: [id] }, values: { [id]: expr } });
      g.link({ node: delay, socket: "done" }, setNode);
    };
    delayCheck("visible still true at 0.5s", 0.5, true);
    delayCheck("visible false at 1.2s", 1.2, false);
    const fin = g.node("variable/set", { config: { variables: [doneId] }, values: { [doneId]: g.lit("bool", true) } });
    g.link({ node: startNode, socket: "done" }, fin);
    // `start` is also the chain tail: its `out` is wired by delayCheck above (one target per socket),
    // so the second delay chain hangs off the first delay's `out`.
  }, 2.5);
}

// delayCheck wires both delays to startNode.out; flow sockets hold a single
// target, so rewire the second delay onto the first delay's `out`.
function fixAnimationFlows(graphObj) {
  const { graph } = graphObj;
  const delays = graph.nodes.map((n, i) => [n, i]).filter(([n]) => graph.declarations[n.declaration].op === "flow/setDelay");
  const start = graph.nodes.findIndex((n) => graph.declarations[n.declaration].op === "animation/start");
  graph.nodes[start].flows.out = { node: delays[0][1], socket: "in" };
  delays[0][0].flows.out = { node: delays[1][1], socket: "in" };
  return graphObj;
}

// ---------------------------------------------------------------------------
// Spec edge-case graphs: math (clamp, inverse, degenerate inputs) and omitted
// default flow sockets. Operands are plain numbers or the strings "NaN",
// "Inf", "-Inf", "-0" (JSON has no literal for those; they are built with
// math/NaN, math/Inf and math/neg). Expected values are written by hand from
// the KHR_interactivity text (Specification.adoc @895b1e2) or evaluated with
// the spec's own formula using JS Math.min/Math.max (NaN-propagating, -0 < +0
// -- the semantics the spec defines for math/min and math/max).
// ---------------------------------------------------------------------------
const SHAPES = {
  float: { n: 1 },
  float2: { n: 2, comb: "math/combine2", ext: "math/extract2" },
  float3: { n: 3, comb: "math/combine3", ext: "math/extract3" },
  float4: { n: 4, comb: "math/combine4", ext: "math/extract4" },
  float2x2: { n: 4, comb: "math/combine2x2", ext: "math/extract2x2" },
  float3x3: { n: 9, comb: "math/combine3x3", ext: "math/extract3x3" },
  float4x4: { n: 16, comb: "math/combine4x4", ext: "math/extract4x4" }
};
const LETTERS = "abcdefghijklmnop".split("");
const dec = (v) => (v === "NaN" ? NaN : v === "Inf" ? Infinity : v === "-Inf" ? -Infinity : v === "-0" ? -0 : v === "+0" ? 0 : v);
// Marks an expected zero as sign-exact ("+0" / "-0"); a plain numeric 0 is compared with a tolerance.
const S = (x) => (Object.is(x, -0) ? "-0" : x === 0 ? "+0" : x);
const show = (v) => (Array.isArray(v) ? `[${v.map(show).join(",")}]` : String(v));

function operand(g, v) {
  if (v === "NaN") return g.out(g.node("math/NaN"));
  if (v === "Inf") return g.out(g.node("math/Inf"));
  if (v === "-Inf") return g.out(g.node("math/neg", { values: { a: operand(g, "Inf") } }));
  if (v === "-0") return g.out(g.node("math/neg", { values: { a: g.lit("float", 0) } }));
  return g.lit("float", v);
}
// A value of `sig` from a number / special string (float, int, bool) or a component array (floatN, floatNxN).
function val(g, sig, x) {
  if (sig === "int" || sig === "bool") return g.lit(sig, x);
  if (sig === "float") return operand(g, x);
  const sh = SHAPES[sig];
  return g.out(g.node(sh.comb, { values: Object.fromEntries(x.map((c, i) => [LETTERS[i], operand(g, c)])) }));
}
// op node -> output socket ref
function call(g, op, values, socket = "value", config) {
  return g.out(g.node(op, { values, ...(config ? { config } : {}) }), socket);
}
// bool expression: float `ref` equals `expected` under the spec's rules. NaN must be NaN, the infinities
// are exact, "+0"/"-0" are sign-exact zeros; any other number (including a plain 0) matches within 1e-4.
function expectFloat(g, ref, expected) {
  if (typeof expected === "string" && /^[+-]0$/.test(expected)) {
    const inv = call(g, "math/div", { a: g.lit("float", 1), b: ref });
    return g.and([g.bin("math/eq", ref, g.lit("float", 0)), g.bin("math/eq", inv, operand(g, expected === "-0" ? "-Inf" : "Inf"))]);
  }
  const e = dec(expected);
  if (typeof e === "number" && Number.isNaN(e)) return call(g, "math/isNaN", { a: ref });
  if (e === Infinity || e === -Infinity) return g.bin("math/eq", ref, operand(g, e > 0 ? "Inf" : "-Inf"));
  return g.near(ref, e);
}
// bool expression: `ref` of `sig` matches `expected`; a component may be null (not checked)
function expectVal(g, sig, ref, expected) {
  if (sig === "float") return expectFloat(g, ref, expected);
  if (sig === "int") return g.bin("math/eq", ref, g.lit("int", expected));
  if (sig === "bool") return g.bin("math/eq", ref, g.lit("bool", expected));
  const ext = g.node(SHAPES[sig].ext, { values: { a: ref } });
  return g.and(expected.map((e, i) => (e === null ? g.lit("bool", true) : expectFloat(g, g.out(ext, String(i)), e))));
}

// A float `fn(a,b,c)` expression over the spec formula, evaluated in JS (Math.min/max: NaN-propagating, -0 < +0).
const specClamp = (a, b, c) => Math.min(Math.max(a, Math.min(b, c)), Math.max(b, c));

function clampGraph() {
  return makeGraph((g) => {
    const triples = [
      [5, 3, 1], [0, 3, 1], [2, 3, 1], [3, 3, 1], [1, 3, 1], [-4, 3, 1], [9, 3, 1], // b > c
      [5, 1, 3], [0, 1, 3], [2, 1, 3], [-4, 1, 3], [1, 1, 1], [2, 2, 2],           // b <= c
      ["NaN", 1, 3], [2, "NaN", 3], [2, 1, "NaN"], ["NaN", 3, 1], [2, "NaN", 1], [2, 3, "NaN"], // NaN in each position
      ["NaN", "NaN", "NaN"], [0, "NaN", "NaN"],
      ["-0", 0, 0], [0, "-0", "-0"], [0, 0, "-0"], ["-0", "-0", 0], [0, "-0", 0], ["-0", 0, "-0"], [0, 0, 0],
      ["-0", "-0", "-0"], [0, "-0", 1], ["-0", 1, "-0"], [0, 1, "-0"], [-1, 0, "-0"], [1, "-0", 0],
      ["Inf", 1, 3], ["-Inf", 3, 1], ["Inf", 3, 1], [0, "Inf", "-Inf"], [0, "-Inf", "Inf"]
    ];
    for (const [a, b, c] of triples) {
      const exp = specClamp(dec(a), dec(b), dec(c));
      const ref = call(g, "math/clamp", { a: val(g, "float", a), b: val(g, "float", b), c: val(g, "float", c) });
      g.pass(`clamp float (${show(a)}, ${show(b)}, ${show(c)})`, expectFloat(g, ref, S(exp)));
    }
    const vecCases = [
      ["float3", [[5, 0, 2], [3, 3, 1], [1, 1, 3]]],
      ["float3", [["NaN", 2, 0], [1, "NaN", 3], [3, 1, "NaN"]]],
      ["float2", [[0, "-0"], ["-0", 0], [0, "-0"]]],
      ["float4", [[0, 9, -2, 5], [3, 3, 3, 3], [1, 1, 1, 1]]],
      ["float2x2", [[0, 5, 9, -1], [3, 1, 1, 3], [1, 3, 3, 1]]]
    ];
    for (const [sig, [a, b, c]] of vecCases) {
      const exp = a.map((x, i) => S(specClamp(dec(x), dec(b[i]), dec(c[i]))));
      const ref = call(g, "math/clamp", { a: val(g, sig, a), b: val(g, sig, b), c: val(g, sig, c) });
      g.pass(`clamp ${sig} (${show(a)}, ${show(b)}, ${show(c)})`, expectVal(g, sig, ref, exp));
    }
    const ints = [[5, 3, 1], [0, 3, 1], [2, 3, 1], [-7, 3, 1], [9, 3, 1], [3, 3, 1], [1, 3, 1], [5, 1, 3], [0, 1, 3], [-9, -2, -5], [0, -2, -5], [-3, -2, -5]];
    for (const [a, b, c] of ints) {
      const exp = Math.min(Math.max(a, Math.min(b, c)), Math.max(b, c));
      g.pass(`clamp int (${a}, ${b}, ${c})`, expectVal(g, "int", call(g, "math/clamp", { a: g.lit("int", a), b: g.lit("int", b), c: g.lit("int", c) }), exp));
    }
  });
}

function inverseGraph() {
  return makeGraph((g) => {
    const Z = (n) => Array(n).fill(0);
    const cases = [
      // [name, sig, matrix, validExpected, inverse (null = all +0)]
      ["2x2 singular", "float2x2", [1, 2, 2, 4], false],
      ["2x2 zero", "float2x2", [0, 0, 0, 0], false],
      ["2x2 negative-zero", "float2x2", ["-0", "-0", "-0", "-0"], false],
      ["2x2 NaN element", "float2x2", [1, "NaN", 0, 1], false],
      ["2x2 all NaN", "float2x2", ["NaN", "NaN", "NaN", "NaN"], false],
      ["2x2 Inf element", "float2x2", [1, "Inf", 0, 1], false],
      ["2x2 determinant overflows to Inf", "float2x2", [1e200, 0, 0, 1e200], false],
      ["2x2 regular", "float2x2", [2, 0, 0, 4], true, [0.5, 0, 0, 0.25]],
      ["2x2 regular rotation", "float2x2", [0, 1, -1, 0], true, [0, -1, 1, 0]],
      ["3x3 singular (dependent rows)", "float3x3", [1, 2, 3, 2, 4, 6, 7, 8, 9], false],
      ["3x3 singular (zero column)", "float3x3", [1, 0, 0, 0, 0, 0, 0, 0, 1], false],
      ["3x3 NaN element", "float3x3", [1, 0, 0, 0, 1, 0, 0, 0, "NaN"], false],
      ["3x3 -Inf element", "float3x3", [1, 0, 0, 0, "-Inf", 0, 0, 0, 1], false],
      ["3x3 regular identity", "float3x3", [1, 0, 0, 0, 1, 0, 0, 0, 1], true, [1, 0, 0, 0, 1, 0, 0, 0, 1]],
      ["3x3 regular diagonal", "float3x3", [2, 0, 0, 0, 4, 0, 0, 0, 5], true, [0.5, 0, 0, 0, 0.25, 0, 0, 0, 0.2]],
      ["4x4 singular (equal rows)", "float4x4", [1, 2, 3, 4, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], false],
      ["4x4 singular (zero)", "float4x4", Z(16), false],
      ["4x4 NaN element", "float4x4", [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, "NaN"], false],
      ["4x4 Inf element", "float4x4", [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, "Inf", 0, 0, 1], false],
      ["4x4 regular translation", "float4x4", [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 3, 4, 5, 1], true, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -3, -4, -5, 1]]
    ];
    for (const [name, sig, m, valid, inv] of cases) {
      const node = g.node("math/inverse", { values: { a: val(g, sig, m) } });
      const parts = [valid ? g.out(node, "isValid") : g.not(g.out(node, "isValid"))];
      // an invalid inverse is the all-(positive)-zero matrix of the same type
      parts.push(expectVal(g, sig, g.out(node, "value"), inv ?? Z(SHAPES[sig].n).map(() => "+0")));
      g.pass(`inverse ${name}`, g.and(parts));
    }
  });
}

const sqh = Math.SQRT1_2;
// Degenerate / special-value inputs of the remaining math ops whose spec text pins the result.
function degenerateGraph() {
  return makeGraph((g) => {
    const t = (name, expr) => g.pass(name, expr);
    // --- min / max: NaN-propagating, -0 < +0 ---
    for (const [op, f] of [["math/min", Math.min], ["math/max", Math.max]]) {
      for (const [a, b] of [[0, "-0"], ["-0", 0], ["-0", "-0"], [0, 0], ["NaN", 1], [1, "NaN"], ["NaN", "NaN"], ["Inf", "-Inf"], [2, 1]]) {
        t(`${op} (${show(a)}, ${show(b)})`, expectFloat(g, call(g, op, { a: val(g, "float", a), b: val(g, "float", b) }), S(f(dec(a), dec(b)))));
      }
    }
    // --- sign / round / saturate / abs of special values ---
    for (const [op, f, xs] of [
      ["math/sign", Math.sign, ["-0", 0, "NaN", "Inf", "-Inf", -3, 2]],
      ["math/abs", Math.abs, ["-0", "NaN", "-Inf", -3]],
      ["math/saturate", (x) => Math.min(Math.max(x, 0), 1), ["-0", "NaN", "Inf", "-Inf", 0.25, 2, -2]],
      ["math/round", (x) => Math.sign(x) * Math.round(Math.abs(x)), [2.5, -2.5, 0.5, -0.5, "-0", "NaN", "Inf", 1.4]]
    ]) {
      for (const x of xs) t(`${op} (${show(x)})`, expectFloat(g, call(g, op, { a: val(g, "float", x) }), S(f(dec(x)))));
    }
    // --- smoothStep: t = saturate((c - min(a, b)) / |b - a|); unordered edges, a == b, NaN ---
    const sstep = (a, b, c) => {
      const x = (c - Math.min(a, b)) / Math.abs(b - a);
      const tt = Math.min(Math.max(x, 0), 1);
      return tt * tt * (3 - 2 * tt);
    };
    for (const [a, b, c] of [[0, 1, 0.25], [1, 0, 0.25], [1, 0, 0.75], [1, 0, 2], [1, 0, -1], [3, 1, 2], [2, 2, 3], [2, 2, 1], [2, 2, 2], ["NaN", 1, 0.5], [0, "NaN", 0.5], [0, 1, "NaN"], [0, "Inf", 1], [0, 1, "Inf"], [0, 1, "-Inf"]]) {
      t(`smoothStep (${show(a)}, ${show(b)}, ${show(c)})`, expectFloat(g, call(g, "math/smoothStep", { a: val(g, "float", a), b: val(g, "float", b), c: val(g, "float", c) }), sstep(dec(a), dec(b), dec(c))));
    }
    t("smoothStep float3 unordered edges", expectVal(g, "float3", call(g, "math/smoothStep", { a: val(g, "float3", [1, 0, 2]), b: val(g, "float3", [0, 1, 2]), c: val(g, "float3", [0.25, 0.75, 2]) }), [sstep(1, 0, 0.25), sstep(0, 1, 0.75), "NaN"]));
    // --- mix: (1 - c) * a + c * b, unclamped, NaN/Inf propagate ---
    for (const [a, b, c] of [[0, 1, 0.5], [0, 1, 2], [0, 1, -1], [1, "Inf", 0], ["NaN", 1, 0.5], [1, 2, "NaN"], [1, "Inf", 1], ["Inf", "-Inf", 0.5]]) {
      const exp = (1 - dec(c)) * dec(a) + dec(c) * dec(b);
      t(`mix (${show(a)}, ${show(b)}, ${show(c)})`, expectFloat(g, call(g, "math/mix", { a: val(g, "float", a), b: val(g, "float", b), c: val(g, "float", c) }), exp));
    }
    // --- length: Inf wins over NaN; all-zero is +0 ---
    for (const [v, sig, exp] of [
      [["NaN", "Inf"], "float2", "Inf"], [["-Inf", "NaN", 1], "float3", "Inf"], [["NaN", 1], "float2", "NaN"], [["-0", "-0"], "float2", "+0"],
      [[3, 4], "float2", 5], [[1, 2, 2], "float3", 3], [["-0", 0, "-0", 0], "float4", "+0"]
    ]) t(`length ${sig} ${show(v)}`, expectFloat(g, call(g, "math/length", { a: val(g, sig, v) }), exp));
    t("length float -3", expectFloat(g, call(g, "math/length", { a: val(g, "float", -3) }), 3));
    // --- normalize: zero / NaN / infinite length => all +0 and isValid=false ---
    const normCases = [
      ["zero float3", "float3", [0, 0, 0], false], ["negative zero float3", "float3", ["-0", "-0", "-0"], false],
      ["NaN float3", "float3", [1, "NaN", 0], false], ["NaN with Inf float3", "float3", ["NaN", "Inf", 0], false],
      ["Inf float2", "float2", ["Inf", 1], false], ["-Inf float4", "float4", [0, 0, "-Inf", 1], false],
      ["zero float", "float", 0, false], ["NaN float", "float", "NaN", false],
      ["unit float3", "float3", [3, 0, 4], true, [0.6, 0, 0.8]], ["float2", "float2", [0, -2], true, [0, -1]], ["float", "float", -5, true, -1],
      ["float4", "float4", [0, 0, 0, 3], true, [0, 0, 0, 1]]
    ];
    for (const [name, sig, v, valid, exp] of normCases) {
      const node = g.node("math/normalize", { values: { a: val(g, sig, v) } });
      const zeros = sig === "float" ? "+0" : Array(SHAPES[sig].n).fill("+0");
      t(`normalize ${name}`, g.and([valid ? g.out(node, "isValid") : g.not(g.out(node, "isValid")), expectVal(g, sig, g.out(node), exp ?? zeros)]));
    }
    // --- quatFromDirections ---
    const qfd = (a, b) => g.node("math/quatFromDirections", { values: { a: val(g, "float3", a), b: val(g, "float3", b) } });
    const ext4 = (n) => g.node("math/extract4", { values: { a: g.out(n) } });
    {
      const n = qfd([1, 0, 0], [1, 0, 0]); // parallel => identity (0,0,0,+-1)
      const e = ext4(n);
      t("quatFromDirections parallel is identity", g.and([expectFloat(g, g.out(e, "0"), 0), expectFloat(g, g.out(e, "1"), 0), expectFloat(g, g.out(e, "2"), 0), g.near(call(g, "math/abs", { a: g.out(e, "3") }), 1)]));
    }
    for (const [name, a] of [["x", [1, 0, 0]], ["y", [0, 1, 0]], ["z", [0, 0, 1]], ["diagonal", [sqh, sqh, 0]]]) {
      const n = qfd(a, a.map((x) => -x)); // antiparallel => w = 0, xyz unit and perpendicular to a
      const e = ext4(n);
      const xyz = call(g, "math/combine3", { a: g.out(e, "0"), b: g.out(e, "1"), c: g.out(e, "2") });
      t(`quatFromDirections antiparallel ${name}`, g.and([
        expectFloat(g, g.out(e, "3"), 0),
        g.near(call(g, "math/length", { a: xyz }), 1),
        g.near(call(g, "math/dot", { a: xyz, b: val(g, "float3", a) }), 0)
      ]));
    }
    t("quatFromDirections x to y", expectVal(g, "float4", g.out(qfd([1, 0, 0], [0, 1, 0])), [0, 0, sqh, sqh]));
    t("quatFromDirections NaN input", expectVal(g, "float4", g.out(qfd([1, "NaN", 0], [0, 1, 0])), ["NaN", "NaN", "NaN", "NaN"]));
    // --- quatToAxisAngle ---
    const qta = (q) => g.node("math/quatToAxisAngle", { values: { a: val(g, "float4", q) } });
    for (const [name, q] of [["identity", [0, 0, 0, 1]], ["w=-1", [0, 0, 0, -1]], ["w=-1 with tiny xyz", [1e-7, 0, 0, -1]]]) {
      const n = qta(q); // |w| close to one => angle 0, axis an axis-aligned unit vector
      const ax = g.node("math/extract3", { values: { a: g.out(n, "axis") } });
      const axisAligned = [0, 1, 2].map((i) => {
        const x = g.out(ax, String(i));
        return g.bin("math/le", call(g, "math/abs", { a: call(g, "math/mul", { a: x, b: call(g, "math/sub", { a: call(g, "math/abs", { a: x }), b: g.lit("float", 1) }) }) }), g.lit("float", 1e-4));
      });
      t(`quatToAxisAngle ${name}`, g.and([expectFloat(g, g.out(n, "angle"), 0), g.near(call(g, "math/length", { a: g.out(n, "axis") }), 1), ...axisAligned]));
    }
    {
      const n = qta([0, 0, sqh, sqh]);
      t("quatToAxisAngle rotation about z", g.and([g.near(g.out(n, "angle"), Math.PI / 2), expectVal(g, "float3", g.out(n, "axis"), [0, 0, 1])]));
    }
    {
      const n = qta([0, 0, 0, "NaN"]);
      t("quatToAxisAngle NaN w propagates", g.and([expectFloat(g, g.out(n, "angle"), "NaN"), expectVal(g, "float3", g.out(n, "axis"), ["NaN", "NaN", "NaN"])]));
    }
    // --- quatFromAxisAngle: no normalization of the axis ---
    const qfa = (axis, angle) => g.out(g.node("math/quatFromAxisAngle", { values: { axis: val(g, "float3", axis), angle: val(g, "float", angle) } }));
    t("quatFromAxisAngle unit axis", expectVal(g, "float4", qfa([0, 0, 1], Math.PI / 2), [0, 0, sqh, sqh]));
    t("quatFromAxisAngle non-unit axis is not normalized", expectVal(g, "float4", qfa([2, 0, 0], Math.PI), [2, 0, 0, 0]));
    t("quatFromAxisAngle zero axis", expectVal(g, "float4", qfa([0, 0, 0], 1), [0, 0, 0, Math.cos(0.5)]));
    t("quatFromAxisAngle NaN axis", expectVal(g, "float4", qfa([1, "NaN", 0], 1), [Math.sin(0.5), "NaN", 0, Math.cos(0.5)]));
    t("quatFromAxisAngle NaN angle", expectVal(g, "float4", qfa([1, 0, 0], "NaN"), ["NaN", "NaN", "NaN", "NaN"]));
    // --- quatAngleBetween: 2 * acos(dot), no normalization, no abs ---
    const qab = (a, b) => call(g, "math/quatAngleBetween", { a: val(g, "float4", a), b: val(g, "float4", b) });
    t("quatAngleBetween identical", expectFloat(g, qab([0, 0, 0, 1], [0, 0, 0, 1]), 0));
    t("quatAngleBetween opposite quaternions is 2*pi", expectFloat(g, qab([0, 0, 0, 1], [0, 0, 0, -1]), 2 * Math.PI));
    t("quatAngleBetween quarter turn", expectFloat(g, qab([0, 0, 0, 1], [0, 0, Math.sin(0.25), Math.cos(0.25)]), 0.5));
    t("quatAngleBetween obtuse dot", expectFloat(g, qab([0, 0, 0, 1], [0, 0, Math.sin(2), Math.cos(2)]), 4));
    t("quatAngleBetween NaN", expectFloat(g, qab([0, 0, 0, "NaN"], [0, 0, 0, 1]), "NaN"));
    // --- quatFromUpForward ---
    const qfu = (up, forward) => g.out(g.node("math/quatFromUpForward", { values: { up: val(g, "float3", up), forward: val(g, "float3", forward) } }));
    t("quatFromUpForward identity", expectVal(g, "float4", qfu([0, 1, 0], [0, 0, 1]), [0, 0, 0, 1]));
    t("quatFromUpForward looking along x", expectVal(g, "float4", qfu([0, 1, 0], [1, 0, 0]), [0, sqh, 0, sqh]));
    t("quatFromUpForward colinear gives a unit quaternion", g.near(call(g, "math/length", { a: qfu([0, 0, 1], [0, 0, 1]) }), 1));
    // --- quatSlerp ---
    const qs = (a, b, c) => g.out(g.node("math/quatSlerp", { values: { a: val(g, "float4", a), b: val(g, "float4", b), c: val(g, "float", c) } }));
    const qz = (deg) => [0, 0, Math.sin(deg / 2), Math.cos(deg / 2)];
    t("quatSlerp c=0", expectVal(g, "float4", qs([0, 0, 0, 1], qz(1), 0), [0, 0, 0, 1]));
    t("quatSlerp c=1", expectVal(g, "float4", qs([0, 0, 0, 1], qz(1), 1), qz(1)));
    t("quatSlerp midpoint", expectVal(g, "float4", qs([0, 0, 0, 1], qz(1), 0.5), qz(0.5)));
    t("quatSlerp unclamped c=2", expectVal(g, "float4", qs([0, 0, 0, 1], qz(1), 2), qz(2)));
    t("quatSlerp b negated (d < 0)", expectVal(g, "float4", qs([0, 0, 0, 1], qz(1).map((x) => -x), 0.5), qz(0.5)));
    t("quatSlerp antiparallel is a no-op", expectVal(g, "float4", qs([0, 0, 0, 1], [0, 0, 0, -1], 0.5), [0, 0, 0, 1]));
    t("quatSlerp identical quaternions", expectVal(g, "float4", qs(qz(1), qz(1), 0.3), qz(1)));
    t("quatSlerp NaN input", expectVal(g, "float4", qs([0, 0, 0, "NaN"], qz(1), 0.5), ["NaN", "NaN", "NaN", "NaN"]));
    // --- vector slerp (float2 / float3) ---
    const vs = (sig, a, b, c) => g.out(g.node("math/slerp", { values: { a: val(g, sig, a), b: val(g, sig, b), c: val(g, "float", c) } }));
    t("slerp float3 zero first vector is linear", expectVal(g, "float3", vs("float3", [0, 0, 0], [1, 2, 3], 0.5), [0.5, 1, 1.5]));
    t("slerp float3 zero second vector is linear", expectVal(g, "float3", vs("float3", [2, 4, 6], [0, 0, 0], 0.5), [1, 2, 3]));
    t("slerp float3 parallel is linear", expectVal(g, "float3", vs("float3", [1, 0, 0], [2, 0, 0], 0.5), [1.5, 0, 0]));
    t("slerp float3 quarter turn", expectVal(g, "float3", vs("float3", [1, 0, 0], [0, 1, 0], 0.5), [sqh, sqh, 0]));
    t("slerp float3 NaN input", expectVal(g, "float3", vs("float3", [1, "NaN", 0], [0, 1, 0], 0.5), ["NaN", "NaN", "NaN"]));
    {
      const r = vs("float3", [1, 0, 0], [-1, 0, 0], 0.5); // antiparallel: unit vector perpendicular to a
      t("slerp float3 antiparallel", g.and([g.near(call(g, "math/length", { a: r }), 1), g.near(call(g, "math/dot", { a: r, b: val(g, "float3", [1, 0, 0]) }), 0)]));
    }
    t("slerp float2 zero first vector is linear", expectVal(g, "float2", vs("float2", [0, 0], [2, 4], 0.5), [1, 2]));
    t("slerp float2 half turn", expectVal(g, "float2", vs("float2", [1, 0], [-1, 0], 0.5), [0, 1]));
    t("slerp float2 quarter turn", expectVal(g, "float2", vs("float2", [1, 0], [0, 1], 0.5), [sqh, sqh]));
    t("slerp float2 length is interpolated", expectVal(g, "float2", vs("float2", [1, 0], [0, 3], 0.5), [Math.cos(Math.PI / 4) * 2, Math.sin(Math.PI / 4) * 2]));
    // --- matDecompose: translation = 4th column, lengths of the first three columns, degenerate => identity rotation ---
    const dec4 = (m) => g.node("math/matDecompose", { values: { a: val(g, "float4x4", m) } });
    const idRot = (n) => {
      const e = g.node("math/extract4", { values: { a: g.out(n, "rotation") } });
      return g.and([expectFloat(g, g.out(e, "0"), 0), expectFloat(g, g.out(e, "1"), 0), expectFloat(g, g.out(e, "2"), 0), g.near(call(g, "math/abs", { a: g.out(e, "3") }), 1)]);
    };
    {
      const n = dec4([0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 3, 0, 5, 6, 7, 1]); // zero first column
      t("matDecompose zero scale column", g.and([expectVal(g, "float3", g.out(n, "translation"), [5, 6, 7]), expectVal(g, "float3", g.out(n, "scale"), [0, 2, 3]), idRot(n)]));
    }
    {
      const n = dec4([1, 0, 0, 0, 0, "NaN", 0, 0, 0, 0, 1, 0, 1, 2, 3, 1]);
      t("matDecompose NaN column", g.and([expectVal(g, "float3", g.out(n, "translation"), [1, 2, 3]), expectVal(g, "float3", g.out(n, "scale"), [1, "NaN", 1]), idRot(n)]));
    }
    {
      const n = dec4([1, 0, 0, 0, 0, 1, 0, 0, "Inf", 0, 1, 0, 0, 0, 0, 1]);
      t("matDecompose infinite column", g.and([expectVal(g, "float3", g.out(n, "scale"), [1, 1, "Inf"]), idRot(n)]));
    }
    {
      const n = dec4([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
      t("matDecompose zero matrix", g.and([expectVal(g, "float3", g.out(n, "scale"), [0, 0, 0]), idRot(n)]));
    }
    {
      const n = dec4([2, 0, 0, 0, 0, 3, 0, 0, 0, 0, 4, 0, 1, 2, 3, 1]);
      t("matDecompose scale + translation", g.and([expectVal(g, "float3", g.out(n, "translation"), [1, 2, 3]), expectVal(g, "float3", g.out(n, "scale"), [2, 3, 4]), idRot(n)]));
    }
    for (const [name, m] of [["mirror x", [-2, 0, 0, 0, 0, 3, 0, 0, 0, 0, 4, 0, 1, 2, 3, 1]], ["mirror z with rotation", [0, 3, 0, 0, -3, 0, 0, 0, 0, 0, -2, 0, 4, 5, 6, 1]]]) {
      const n = dec4(m); // negative determinant: whichever of the spec's four options is used, recomposing gives back the input
      const back = call(g, "math/matCompose", { translation: g.out(n, "translation"), rotation: g.out(n, "rotation"), scale: g.out(n, "scale") });
      t(`matDecompose ${name} recomposes`, expectVal(g, "float4x4", back, m));
    }
  }, 2);
}

// Every flow link below omits the `socket` property of the target (spec: the
// default input flow socket "in" is used). Covers immediate links as well as
// continuations that are queued or deferred (for/while `completed`, setDelay `done`).
function flowDefaultGraph() {
  const built = makeGraph((g) => {
    const I = (v) => g.lit("int", v);
    const B = (v) => g.lit("bool", v);
    const flag = (name) => {
      const id = g.variable(`HasPassed_${name}`, "bool", false);
      g.subTests.push({ name, resultVarId: id, successResultVarId: id, resultVarType: "bool", expectedResultValue: [true] });
      return g.node("variable/set", { config: { variables: [id] }, values: { [id]: B(true) } });
    };
    const cases = [];
    const add = (build) => cases.push(build);
    // for: loopBody and completed
    add((root) => {
      const f = g.node("flow/for", { config: { initialIndex: 0 }, values: { startIndex: I(0), endIndex: I(3) } });
      g.link({ node: root.n, socket: root.s }, f);
      g.link({ node: f, socket: "loopBody" }, flag("for.loopBody omitted socket"));
      g.link({ node: f, socket: "completed" }, flag("for.completed omitted socket"));
    });
    // for.completed -> for -> completed (queued continuation chains)
    add((root) => {
      const f1 = g.node("flow/for", { config: { initialIndex: 0 }, values: { startIndex: I(0), endIndex: I(2) } });
      const f2 = g.node("flow/for", { config: { initialIndex: 0 }, values: { startIndex: I(0), endIndex: I(2) } });
      g.link({ node: root.n, socket: root.s }, f1);
      g.link({ node: f1, socket: "completed" }, f2);
      g.link({ node: f2, socket: "completed" }, flag("for.completed -> for.completed omitted socket"));
    });
    // for with zero iterations still completes
    add((root) => {
      const f = g.node("flow/for", { config: { initialIndex: 0 }, values: { startIndex: I(0), endIndex: I(0) } });
      g.link({ node: root.n, socket: root.s }, f);
      g.link({ node: f, socket: "completed" }, flag("for(0 iterations).completed omitted socket"));
    });
    // while.completed and while.loopBody via a condition that is true once
    add((root) => {
      const w = g.node("flow/while", { values: { condition: B(false) } });
      g.link({ node: root.n, socket: root.s }, w);
      g.link({ node: w, socket: "completed" }, flag("while.completed omitted socket"));
    });
    // queued completed -> nested while -> completed
    add((root) => {
      const f = g.node("flow/for", { config: { initialIndex: 0 }, values: { startIndex: I(0), endIndex: I(1) } });
      const w = g.node("flow/while", { values: { condition: B(false) } });
      g.link({ node: root.n, socket: root.s }, f);
      g.link({ node: f, socket: "completed" }, w);
      g.link({ node: w, socket: "completed" }, flag("for.completed -> while.completed omitted socket"));
    });
    // for.completed -> branch / switch / doN / sequence (every kind of target)
    add((root) => {
      const f = g.node("flow/for", { config: { initialIndex: 0 }, values: { startIndex: I(0), endIndex: I(1) } });
      const br = g.node("flow/branch", { values: { condition: B(true) } });
      g.link({ node: root.n, socket: root.s }, f);
      g.link({ node: f, socket: "completed" }, br);
      g.link({ node: br, socket: "true" }, flag("for.completed -> branch.true omitted socket"));
    });
    add((root) => {
      const f = g.node("flow/for", { config: { initialIndex: 0 }, values: { startIndex: I(0), endIndex: I(1) } });
      const sw = g.node("flow/switch", { config: { cases: [1, 2] }, values: { selection: I(2) } });
      g.link({ node: root.n, socket: root.s }, f);
      g.link({ node: f, socket: "completed" }, sw);
      g.link({ node: sw, socket: "2" }, flag("for.completed -> switch case omitted socket"));
    });
    add((root) => {
      const f = g.node("flow/for", { config: { initialIndex: 0 }, values: { startIndex: I(0), endIndex: I(1) } });
      const dn = g.node("flow/doN", { values: { n: I(1) } });
      g.link({ node: root.n, socket: root.s }, f);
      g.link({ node: f, socket: "completed" }, dn);
      g.link({ node: dn, socket: "out" }, flag("for.completed -> doN.out omitted socket"));
    });
    add((root) => {
      const f = g.node("flow/for", { config: { initialIndex: 0 }, values: { startIndex: I(0), endIndex: I(1) } });
      const sq = g.node("flow/sequence");
      g.link({ node: root.n, socket: root.s }, f);
      g.link({ node: f, socket: "completed" }, sq);
      g.link({ node: sq, socket: "a" }, flag("for.completed -> sequence omitted socket (a)"));
      g.link({ node: sq, socket: "b" }, flag("for.completed -> sequence omitted socket (b)"));
    });
    // for.completed -> variable/set -> variable/set (default link between plain flow nodes)
    add((root) => {
      const f = g.node("flow/for", { config: { initialIndex: 0 }, values: { startIndex: I(0), endIndex: I(1) } });
      const s1 = flag("for.completed -> set (1)");
      const s2 = flag("set.out -> set omitted socket (2)");
      g.link({ node: root.n, socket: root.s }, f);
      g.link({ node: f, socket: "completed" }, s1);
      g.link({ node: s1, socket: "out" }, s2);
    });
    // deferred: setDelay.done and setDelay.out
    add((root) => {
      const d = g.node("flow/setDelay", { values: { duration: g.lit("float", 0.1) } });
      g.link({ node: root.n, socket: root.s }, d);
      g.link({ node: d, socket: "out" }, flag("setDelay.out omitted socket"));
      g.link({ node: d, socket: "done" }, flag("setDelay.done omitted socket"));
    });
    // deferred then queued: setDelay.done -> for.completed
    add((root) => {
      const d = g.node("flow/setDelay", { values: { duration: g.lit("float", 0.1) } });
      const f = g.node("flow/for", { config: { initialIndex: 0 }, values: { startIndex: I(0), endIndex: I(2) } });
      g.link({ node: root.n, socket: root.s }, d);
      g.link({ node: d, socket: "done" }, f);
      g.link({ node: f, socket: "completed" }, flag("setDelay.done -> for.completed omitted socket"));
    });
    // variable/interpolate.done
    add((root) => {
      const v = g.variable("interpolated", "float", 0);
      const it = g.node("variable/interpolate", {
        config: { variable: v, useSlerp: false },
        values: { value: g.lit("float", 1), duration: g.lit("float", 0.1), p1: g.lit("float2", [0, 0]), p2: g.lit("float2", [1, 1]) }
      });
      g.link({ node: root.n, socket: root.s }, it);
      g.link({ node: it, socket: "done" }, flag("variable/interpolate.done omitted socket"));
    });
    // root: sequence of independent cases; its own links omit the socket too
    const keys = cases.map((_, i) => String.fromCharCode(97 + i));
    const seq = g.node("flow/sequence");
    g.push(seq);
    g.tails = [];
    cases.forEach((c, i) => c({ n: seq, s: keys[i] }));
  }, 1.5);
  // strip every explicit default target socket
  for (const n of built.graph.nodes) for (const f of Object.values(n.flows ?? {})) if (f.socket === "in") delete f.socket;
  return built;
}


// ---------------------------------------------------------------------------
// Object Model pointer regression suites (read-only set, valid primitive and
// light references, out-of-range indices, type mismatch, unknown properties,
// and KHR_animation_pointer channels). Spec: Specification.adoc pointer/get
// l.4094-4112 and pointer/set l.4140-4160, ObjectModel.adoc basics 7 and 8.
// ---------------------------------------------------------------------------
function omBase() {
  return {
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [
      { name: "root", mesh: 0, children: [1], extensions: { KHR_lights_punctual: { light: 0 }, KHR_node_visibility: { visible: true } } },
      { name: "child", matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }
    ],
    cameras: [{ type: "perspective", perspective: { yfov: 0.8, znear: 0.1, zfar: 100, aspectRatio: 1.5 } }],
    meshes: [{ primitives: [{ attributes: {}, material: 0 }, { attributes: {} }] }],
    materials: [
      {
        name: "m0",
        doubleSided: true,
        pbrMetallicRoughness: { baseColorFactor: [1, 0, 0, 1], roughnessFactor: 0 },
        extensions: { KHR_materials_clearcoat: { clearcoatFactor: 0 } }
      }
    ]
  };
}
const OM_EXT_USED = ["KHR_interactivity", "KHR_lights_punctual", "KHR_node_visibility", "KHR_materials_clearcoat", "KHR_animation_pointer"];
function omLights() {
  return { KHR_lights_punctual: { lights: [{ type: "point", intensity: 2 }] } };
}

function omPointersGraph() {
  return makeGraph((g) => {
    const I = (v) => g.lit("int", v);
    // read-only set -> err, property unchanged
    g.checkSet("set err: read-only node matrix", "/nodes/[n]/matrix", "float4x4", [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 5, 5, 1], { params: { n: I(1) }, expectErr: true });
    g.checkSet("set err: read-only doubleSided (unchanged)", "/materials/[m]/doubleSided", "bool", false, {
      params: { m: I(0) }, expectErr: true, then: { pointer: "/materials/[m]/doubleSided", sig: "bool", value: true }
    });
    g.checkSet("set err: read-only nodes.length", "/nodes.length", "int", 5, { expectErr: true });
    g.checkSet("set err: read-only globalMatrix", "/nodes/[n]/globalMatrix", "float4x4", [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], { params: { n: I(0) }, expectErr: true });
    g.checkSet("set err: read-only node mesh ref", "/nodes/[n]/mesh", "ref", "/meshes/0", { params: { n: I(0) }, expectErr: true });
    g.checkSet("set ok: writable translation", "/nodes/[n]/translation", "float3", [1, 2, 3], { params: { n: I(0) }, then: { pointer: "/nodes/[n]/translation", sig: "float3", value: [1, 2, 3] } });
    g.checkSet("set ok: writable clearcoatFactor", "/materials/[m]/extensions/KHR_materials_clearcoat/clearcoatFactor", "float", 0.25, {
      params: { m: I(0) }, then: { pointer: "/materials/[m]/extensions/KHR_materials_clearcoat/clearcoatFactor", sig: "float", value: 0.25 }
    });
    // unknown / unresolvable property -> err
    g.checkSet("set err: unknown node property", "/nodes/[n]/foo", "float", 1, { params: { n: I(0) }, expectErr: true });
    g.checkSet("set err: unknown material property", "/materials/[m]/notAProperty", "float", 1, { params: { m: I(0) }, expectErr: true });
    g.checkSet("set err: unknown root property", "/foo/0/bar", "float", 1, { expectErr: true });
    g.checkSet("set err: property of a missing array element", "/nodes/[n]/translation", "float3", [1, 1, 1], { params: { n: I(99) }, expectErr: true });
    g.checkSet("set err: mesh weights not an object model pointer", "/meshes/[m]/weights/0", "float", 1, { params: { m: I(0) }, expectErr: true });
    g.checkSet("set err: node weights float[]", "/nodes/[n]/weights", "float", 1, { params: { n: I(0) }, expectErr: true });
    g.checkGet("get invalid: unknown node property", "/nodes/[n]/foo", "float", { valid: false }, { n: I(0) });
    g.checkGet("get invalid: unknown root property", "/foo/0/bar", "float", { valid: false });
    // valid references: mesh primitives, material, light
    g.checkGet("get ref: mesh primitive", "/meshes/[m]/primitives/[p]", "ref", { valid: true }, { m: I(0), p: I(0) });
    {
      const mat = g.get("/meshes/[m]/primitives/[p]/material", "ref", { m: I(0), p: I(0) });
      const ds = g.get("/materials/{x}/doubleSided", "bool", { x: g.out(mat) });
      g.pass("ref chain: primitive -> material -> doubleSided", g.and([g.out(mat, "isValid"), g.out(ds, "isValid"), g.bin("math/eq", g.out(ds), g.lit("bool", true))]));
    }
    {
      const mesh = g.get("/meshes/[m]", "ref", { m: I(0) });
      const prim = g.get("/meshes/{m}/primitives/[p]", "ref", { m: g.out(mesh), p: I(1) });
      const both = g.get("/meshes/{m}/primitives/{p}", "ref", { m: g.out(mesh), p: g.out(prim) });
      g.pass("ref: /meshes/{m}/primitives/{p} with two references", g.and([g.out(mesh, "isValid"), g.out(prim, "isValid"), g.out(both, "isValid")]));
      const noMat = g.get("/meshes/{m}/primitives/{p}/material", "ref", { m: g.out(mesh), p: g.out(prim) });
      g.pass("ref: primitive without material has no material reference", g.not(g.out(noMat, "isValid")));
    }
    g.checkGet("get ref: node light", "/nodes/[n]/extensions/KHR_lights_punctual/light", "ref", { valid: true }, { n: I(0) });
    {
      const light = g.get("/nodes/[n]/extensions/KHR_lights_punctual/light", "ref", { n: I(0) });
      const intensity = g.get("/extensions/KHR_lights_punctual/lights/{l}/intensity", "float", { l: g.out(light) });
      g.pass("light intensity through node light reference", g.and([g.out(intensity, "isValid"), g.near(g.out(intensity), 2)]));
    }
    g.checkGet("get invalid: node without light", "/nodes/[n]/extensions/KHR_lights_punctual/light", "ref", { valid: false }, { n: I(1) });
    // out-of-range indices are invalid
    g.checkGet("oor: /nodes/[n] ref", "/nodes/[n]", "ref", { valid: false }, { n: I(99) });
    g.checkGet("oor: /nodes/[n] ref equal to length", "/nodes/[n]", "ref", { valid: false }, { n: I(2) });
    g.checkGet("in range: last node ref", "/nodes/[n]", "ref", { valid: true }, { n: I(1) });
    g.checkGet("oor: /materials/[m] ref", "/materials/[m]", "ref", { valid: false }, { m: I(1) });
    g.checkGet("oor: /meshes/[m] ref", "/meshes/[m]", "ref", { valid: false }, { m: I(7) });
    g.checkGet("oor: /cameras/[c] ref", "/cameras/[c]", "ref", { valid: false }, { c: I(1) });
    g.checkGet("oor: /scenes/[s] ref", "/scenes/[s]", "ref", { valid: false }, { s: I(1) });
    g.checkGet("oor: /meshes/[m]/primitives/[p] ref", "/meshes/[m]/primitives/[p]", "ref", { valid: false }, { m: I(0), p: I(2) });
    g.checkGet("oor: primitive of a missing mesh", "/meshes/[m]/primitives/[p]", "ref", { valid: false }, { m: I(3), p: I(0) });
    g.checkGet("oor: /nodes/[n]/children/[c] ref", "/nodes/[n]/children/[c]", "ref", { valid: false }, { n: I(0), c: I(1) });
    g.checkGet("in range: child ref", "/nodes/[n]/children/[c]", "ref", { valid: true }, { n: I(0), c: I(0) });
    g.checkGet("oor: /scenes/[s]/nodes/[i] ref", "/scenes/[s]/nodes/[i]", "ref", { valid: false }, { s: I(0), i: I(3) });
    g.checkGet("oor: light ref", "/extensions/KHR_lights_punctual/lights/[l]", "ref", { valid: false }, { l: I(1) });
    g.checkGet("oor: animations ref (no animations)", "/animations/[a]", "ref", { valid: false }, { a: I(0) });
    g.checkGet("oor: translation of missing node", "/nodes/[n]/translation", "float3", { valid: false }, { n: I(2) });
    g.checkGet("oor: material factor of missing material", "/materials/[m]/pbrMetallicRoughness/roughnessFactor", "float", { valid: false }, { m: I(5) });
    // type mismatch is invalid
    g.checkGet("nodes.length as int", "/nodes.length", "int", { valid: true, value: 2 });
    g.checkGet("type mismatch: nodes.length as float", "/nodes.length", "float", { valid: false });
    g.checkGet("type mismatch: doubleSided as int", "/materials/[m]/doubleSided", "int", { valid: false }, { m: I(0) });
    g.checkGet("type mismatch: translation as float4", "/nodes/[n]/translation", "float4", { valid: false }, { n: I(0) });
    g.checkGet("type mismatch: roughnessFactor as int", "/materials/[m]/pbrMetallicRoughness/roughnessFactor", "int", { valid: false }, { m: I(0) });
    g.checkGet("type mismatch: node mesh as int", "/nodes/[n]/mesh", "int", { valid: false }, { n: I(0) });
    g.checkGet("type mismatch: children.length as float", "/nodes/[n]/children.length", "float", { valid: false }, { n: I(0) });
  }, 1);
}

// Animation with KHR_animation_pointer channels over 2 keys (t=0, t=1):
// material baseColorFactor (LINEAR float4), a KHR_materials_clearcoat factor
// (LINEAR float), roughnessFactor (LINEAR, checked mid-way), a node
// translation (LINEAR float3), a KHR_node_visibility bool (STEP, ubyte).
function omAnimationGraph() {
  return makeGraph((g) => {
    const I = (v) => g.lit("int", v);
    const animRef = g.get("/animations/[a]", "ref", { a: I(0) });
    const startNode = g.node("animation/start", {
      values: { animation: g.out(animRef), startTime: g.lit("float", 0), endTime: g.lit("float", 1), speed: g.lit("float", 1) }
    });
    g.push(startNode);
    const mkId = (name) => {
      const id = g.variable(`HasPassed_${name}`, "bool", false);
      g.subTests.push({ name, resultVarId: id, successResultVarId: id, resultVarType: "bool", expectedResultValue: [true] });
      return id;
    };
    const midId = mkId("roughness mid-animation is between keys");
    const delay = g.node("flow/setDelay", { values: { duration: g.lit("float", 0.5) } });
    g.link({ node: startNode, socket: "out" }, delay);
    const mid = g.get("/materials/[m]/pbrMetallicRoughness/roughnessFactor", "float", { m: I(0) });
    const midExpr = g.and([g.out(mid, "isValid"), g.bin("math/gt", g.out(mid), g.lit("float", 0.2)), g.bin("math/lt", g.out(mid), g.lit("float", 0.9))]);
    g.link({ node: delay, socket: "done" }, g.node("variable/set", { config: { variables: [midId] }, values: { [midId]: midExpr } }));
    const endId = mkId("pointer channels reach the last keyframe");
    const checks = [];
    const baseColor = g.get("/materials/[m]/pbrMetallicRoughness/baseColorFactor", "float4", { m: I(0) });
    checks.push(g.out(baseColor, "isValid"), g.valueIs(baseColor, "float4", [0, 0, 1, 1]));
    const clearcoat = g.get("/materials/[m]/extensions/KHR_materials_clearcoat/clearcoatFactor", "float", { m: I(0) });
    checks.push(g.out(clearcoat, "isValid"), g.valueIs(clearcoat, "float", 0.8));
    const rough = g.get("/materials/[m]/pbrMetallicRoughness/roughnessFactor", "float", { m: I(0) });
    checks.push(g.out(rough, "isValid"), g.valueIs(rough, "float", 1));
    const translation = g.get("/nodes/[n]/translation", "float3", { n: I(1) });
    checks.push(g.out(translation, "isValid"), g.valueIs(translation, "float3", [3, 0, 0]));
    const visible = g.get("/nodes/[n]/extensions/KHR_node_visibility/visible", "bool", { n: I(0) });
    checks.push(g.out(visible, "isValid"), g.valueIs(visible, "bool", false));
    g.link({ node: startNode, socket: "done" }, g.node("variable/set", { config: { variables: [endId] }, values: { [endId]: g.and(checks) } }));
  }, 2.5);
}

function omAnimationAsset(header) {
  const f32 = (arr) => arr.flatMap((x) => [...new Uint8Array(new Float32Array([x]).buffer)]);
  const bytes = [];
  const views = [];
  const accessors = [];
  const add = (data, accessor) => {
    while (bytes.length % 4) bytes.push(0);
    views.push({ buffer: 0, byteOffset: bytes.length, byteLength: data.length });
    bytes.push(...data);
    accessors.push({ bufferView: views.length - 1, ...accessor });
  };
  add(f32([0, 1]), { componentType: 5126, count: 2, type: "SCALAR", min: [0], max: [1] }); // 0 input
  add(f32([1, 0, 0, 1, 0, 0, 1, 1]), { componentType: 5126, count: 2, type: "VEC4" }); // 1 baseColor
  add(f32([0, 0.8]), { componentType: 5126, count: 2, type: "SCALAR" }); // 2 clearcoat
  add(f32([0, 1]), { componentType: 5126, count: 2, type: "SCALAR" }); // 3 roughness
  add(f32([0, 0, 0, 3, 0, 0]), { componentType: 5126, count: 2, type: "VEC3" }); // 4 translation
  add([1, 0], { componentType: 5121, count: 2, type: "SCALAR" }); // 5 visible (ubyte)
  const ptr = (pointer) => ({ path: "pointer", extensions: { KHR_animation_pointer: { pointer } } });
  const chan = (sampler, pointer) => ({ sampler, target: ptr(pointer) });
  const lin = (output) => ({ input: 0, output, interpolation: "LINEAR" });
  const { graph, subTests } = omAnimationGraph();
  const bin = Uint8Array.from(bytes);
  const json = {
    asset: { generator: "gltf-interactivity gen-gltf21-conformance", ...header },
    extensionsUsed: OM_EXT_USED,
    ...omBase(),
    buffers: [{ byteLength: bin.length }],
    bufferViews: views,
    accessors,
    animations: [
      {
        samplers: [lin(1), lin(2), lin(3), lin(4), { input: 0, output: 5, interpolation: "STEP" }],
        channels: [
          chan(0, "/materials/0/pbrMetallicRoughness/baseColorFactor"),
          chan(1, "/materials/0/extensions/KHR_materials_clearcoat/clearcoatFactor"),
          chan(2, "/materials/0/pbrMetallicRoughness/roughnessFactor"),
          chan(3, "/nodes/1/translation"),
          chan(4, "/nodes/0/extensions/KHR_node_visibility/visible")
        ]
      }
    ],
    extensions: { ...omLights(), KHR_interactivity: { graphs: [graph], graph: 0 } }
  };
  return { json, bin, subTests };
}

function omPointersAsset(header) {
  const { graph, subTests } = omPointersGraph();
  return {
    json: {
      asset: { generator: "gltf-interactivity gen-gltf21-conformance", ...header },
      extensionsUsed: OM_EXT_USED.filter((e) => e !== "KHR_animation_pointer"),
      ...omBase(),
      extensions: { ...omLights(), KHR_interactivity: { graphs: [graph], graph: 0 } }
    },
    bin: null,
    subTests
  };
}

// ---------------------------------------------------------------------------
// Assets
// ---------------------------------------------------------------------------
function animationAsset(header, active) {
  const bin = new Uint8Array(16);
  const dv = new DataView(bin.buffer);
  [0, 1, 2].forEach((t, i) => dv.setFloat32(i * 4, t, true));
  bin.set([1, 0, 1], 12);
  const { graph, subTests } = fixAnimationFlows(animationGraph(active));
  const json = {
    ...assetJson(header),
    extensionsUsed: ["KHR_interactivity"],
    buffers: [{ byteLength: 16 }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 12 }, { buffer: 0, byteOffset: 12, byteLength: 3 }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: "SCALAR", min: [0], max: [2] },
      { bufferView: 1, componentType: 5121, count: 3, type: "SCALAR" }
    ],
    animations: [{ samplers: [{ input: 0, output: 1, interpolation: "STEP" }], channels: [{ sampler: 0, target: { node: 0, path: "visible" } }] }],
    extensions: { KHR_interactivity: { graphs: [graph], graph: 0 } }
  };
  return { json, bin, subTests };
}

function pointerAsset(header, graphObj, overrides = {}) {
  const { graph, subTests } = graphObj;
  return { json: { ...assetJson(header), ...overrides, extensions: { KHR_interactivity: { graphs: [graph], graph: 0 } } }, bin: null, subTests };
}

// Deviations found by the gltf-cts conformance suite (KHR_interactivity spec +
// ObjectModel.adoc), plain glTF 2.0 asset: input flow socket names, unsupported
// operations, `*.length` of absent arrays, static-matrix nodes, escaped
// template parameter ids and simultaneous variable/set.
function specDeviationsGraph() {
  return makeGraph((g) => {
    const I = (v) => g.lit("int", v);
    const B = (v) => g.lit("bool", v);
    // Flows must point forward, so a probe is built AFTER its flow/sequence:
    // `probe(hit)` receives the hit-flag variable id, creates the target node(s)
    // and returns the { node, socket } the sequence's branch 0 flows into. The
    // main chain continues on branch 1, after the probe has run.
    const probe = (name, build) => {
      const id = g.variable(`Hit_${name}`, "bool", false);
      const seq = g.node("flow/sequence");
      g.push(seq);
      g.tails = [{ node: seq, socket: "1" }];
      const setHit = () => g.node("variable/set", { config: { variables: [id] }, values: { [id]: B(true) } });
      g.nodes[seq].flows ??= {};
      g.nodes[seq].flows["0"] = build(setHit);
      return g.out(g.node("variable/get", { config: { variable: id } }));
    };
    // 1. unknown / unconnected input flow sockets must not activate the node
    for (const [name, socket] of [["bogus socket name", "bogus"], ["an output socket name", "out"], ["a numeric socket name", "0"]]) {
      const hit = probe(`socket ${name}`, (setHit) => ({ node: setHit(), socket }));
      g.pass(`flow to ${name} does not activate variable/set`, g.not(hit));
    }
    {
      const hit = probe("branch", (setHit) => {
        const br = g.node("flow/branch", { values: { condition: B(true) } });
        g.nodes[br].flows = { true: { node: setHit(), socket: "in" } };
        return { node: br, socket: "reset" };
      });
      g.pass("flow to flow/branch input `reset` does not activate it", g.not(hit));
    }
    {
      const hit = probe("ok", (setHit) => ({ node: setHit(), socket: "in" }));
      g.pass("flow to the real input socket activates the node", hit);
    }
    // 2. unsupported operations never activate their output flows
    {
      g.decls.push({ op: "EXT_vendor/unknownOp", extension: "EXT_vendor" });
      const declaration = g.decls.length - 1;
      const hit = probe("unsupported", (setHit) => {
        const u = g.nodes.length;
        g.nodes.push({ declaration });
        g.nodes[u].flows = { out: { node: setHit(), socket: "in" } };
        return { node: u, socket: "in" };
      });
      g.pass("an unsupported operation never activates its output flow", g.not(hit));
    }
    // 3. `*.length` of absent arrays is valid and 0 (ObjectModel.adoc)
    for (const p of ["/skins.length", "/animations.length", "/cameras.length", "/materials.length", "/meshes.length"]) {
      g.checkGet(`${p} of an absent array is 0`, p, "int", { valid: true, value: 0 });
    }
    g.checkGet("/nodes/[n]/children.length without children is 0", "/nodes/[n]/children.length", "int", { valid: true, value: 0 }, { n: I(0) });
    g.checkGet("/nodes.length present", "/nodes.length", "int", { valid: true, value: 3 });
    g.checkGet("/nodes/[n]/children.length of a missing node is invalid", "/nodes/[n]/children.length", "int", { valid: false }, { n: I(9) });
    // 4. static-matrix node (node 1: translation (3,4,5) in the last column)
    g.checkGet("matrix-only node translation", "/nodes/[n]/translation", "float3", { valid: true, value: [3, 4, 5] }, { n: I(1) });
    g.checkGet("matrix-only node rotation is undefined", "/nodes/[n]/rotation", "float4", { valid: false }, { n: I(1) });
    g.checkGet("matrix-only node scale is undefined", "/nodes/[n]/scale", "float3", { valid: false }, { n: I(1) });
    g.checkGet("TRS node translation", "/nodes/[n]/translation", "float3", { valid: true, value: [1, 2, 3] }, { n: I(2) });
    g.checkGet("node without TRS or matrix translation default", "/nodes/[n]/translation", "float3", { valid: true, value: [0, 0, 0] }, { n: I(0) });
    g.checkSet("set translation of a matrix-only node", "/nodes/[n]/translation", "float3", [7, 8, 9], { params: { n: I(1) }, then: { pointer: "/nodes/[n]/translation", sig: "float3", value: [7, 8, 9] } });
    g.checkSet("err: set rotation of a matrix-only node", "/nodes/[n]/rotation", "float4", [0, 0, 0, 1], { params: { n: I(1) }, expectErr: true });
    // 5. template parameter ids are JSON-pointer escaped
    // The index comes from a variable so compiled runtimes cannot inline it
    // into the pointer string: the escaped socket id must be looked up at run time.
    const idxVar = g.variable("escape_index", "int", 2);
    const idx = () => g.out(g.node("variable/get", { config: { variable: idxVar } }));
    g.checkGet("[my~1index] resolves the socket my/index", "/nodes/[my~1index]/translation", "float3", { valid: true, value: [1, 2, 3] }, { "my/index": idx() });
    g.checkGet("[a~0b] resolves the socket a~b", "/nodes/[a~0b]/translation", "float3", { valid: true, value: [1, 2, 3] }, { "a~b": idx() });
    // 6. variable/set evaluates all inputs before assigning any
    {
      const a = g.variable("swap_a", "int", 1);
      const b = g.variable("swap_b", "int", 2);
      const c = g.variable("swap_c", "int", 3);
      const getA = g.node("variable/get", { config: { variable: a } });
      const getB = g.node("variable/get", { config: { variable: b } });
      const getC = g.node("variable/get", { config: { variable: c } });
      g.push(g.node("variable/set", { config: { variables: [a, b, c] }, values: { [a]: g.out(getB), [b]: g.out(getC), [c]: g.out(getA) } }));
      const eq = (id, v) => g.bin("math/eq", g.out(g.node("variable/get", { config: { variable: id } })), I(v));
      g.pass("variable/set with several variables rotates a, b, c simultaneously", g.and([eq(a, 2), eq(b, 3), eq(c, 1)]));
    }
  });
}

// ---------------------------------------------------------------------------
// flow/sequence with any number of outputs (Specification.adoc "Sequence" and
// "Socket Order"): outputs run one after another in ascending order of the
// UTF-16 code units of their ids. `order` lists the ids in the order they must
// run; the JSON gets them in reverse so that nothing passes by accident.
// ---------------------------------------------------------------------------
function sequenceOrderGraph() {
  return makeGraph((g) => {
    const I = (v) => g.lit("int", v);
    const read = (id) => g.out(g.node("variable/get", { config: { variable: id } }));
    const set = (id, value) => g.node("variable/set", { config: { variables: [id] }, values: { [id]: value } });
    // `body(entry, step)` wires a flow tree to `entry`; step(rank) makes a node
    // that must be the rank-th to run. Passes if `count` steps ran, in order.
    const ordered = (name, count, body) => {
      const n = g.variable(`Steps_${name}`, "int", 0);
      const ok = g.variable(`InOrder_${name}`, "bool", true);
      const step = (rank) => {
        const check = set(ok, g.and([read(ok), g.bin("math/eq", read(n), I(rank))]));
        g.link({ node: check, socket: "out" }, set(n, g.bin("math/add", read(n), I(1))));
        return check;
      };
      const split = g.node("flow/sequence");
      g.push(split);
      body({ node: split, socket: "0" }, step);
      g.tails = [{ node: split, socket: "1" }];
      g.pass(name, g.and([read(ok), g.bin("math/eq", read(n), I(count))]));
    };
    const flat = (name, order) =>
      ordered(name, order.length, (entry, step) => {
        const seq = g.node("flow/sequence");
        g.link(entry, seq);
        for (let rank = order.length - 1; rank >= 0; rank -= 1) g.link({ node: seq, socket: order[rank] }, step(rank));
      });
    flat("12 outputs named 0 to 11: 10 and 11 run before 2", ["0", "1", "10", "11", "2", "3", "4", "5", "6", "7", "8", "9"]);
    flat("12 zero-padded outputs run in numeric order", ["00", "01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11"]);
    flat("30 zero-padded outputs", Array.from({ length: 30 }, (_, i) => String(i).padStart(2, "0")));
    flat("mixed widths and names", ["01", "1", "A", "B", "_", "a", "a0", "aa", "b", "in", "\u00e9", "\u{1F855}", "\uFFFD"]);
    ordered("sequences nested in sequences", 6, (entry, step) => {
      const [a, b, c, d] = [0, 1, 2, 3].map(() => g.node("flow/sequence"));
      g.link(entry, a);
      g.link({ node: a, socket: "0" }, b);
      g.link({ node: a, socket: "2" }, c);
      g.link({ node: c, socket: "1" }, d);
      const at = [[b, "0"], [b, "1"], [a, "1"], [c, "0"], [d, "0"], [d, "1"]];
      at.forEach(([node, socket], rank) => g.link({ node, socket }, step(rank)));
    });
    // one inner sequence entered from two outputs runs twice: 1, 2, then 3,
    // then 1, 2 again (kept as decimal digits)
    ordered("a sequence entered twice runs twice", 5, (entry) => {
      const log = g.variable("Log_twice", "int", 0);
      const n = g.vars.findIndex((v) => v.name === "Steps_a sequence entered twice runs twice");
      const ok = g.vars.findIndex((v) => v.name === "InOrder_a sequence entered twice runs twice");
      const digit = (d) => {
        const w = set(log, g.bin("math/add", g.bin("math/mul", read(log), I(10)), I(d)));
        const c = set(n, g.bin("math/add", read(n), I(1)));
        g.link({ node: w, socket: "out" }, c);
        return { first: w, last: c };
      };
      const outer = g.node("flow/sequence");
      const inner = g.node("flow/sequence");
      g.link(entry, outer);
      g.link({ node: outer, socket: "0" }, inner);
      g.link({ node: outer, socket: "1" }, digit(3).first);
      g.link({ node: outer, socket: "2" }, inner);
      g.link({ node: inner, socket: "0" }, digit(1).first);
      g.link({ node: inner, socket: "1" }, digit(2).first);
      g.link({ node: outer, socket: "3" }, set(ok, g.bin("math/eq", read(log), I(12312))));
    });
  });
}

function specDeviationsAsset() {
  return pointerAsset({ version: "2.0" }, specDeviationsGraph(), {
    shapes: undefined,
    files: undefined,
    externalAssets: undefined,
    materials: undefined,
    scenes: [{ nodes: [0, 1, 2] }],
    nodes: [{ name: "plain" }, { name: "matrix", matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 3, 4, 5, 1] }, { name: "trs", translation: [1, 2, 3] }]
  });
}

const SUITE = [
  { name: "pointers_get", ...pointerAsset(A21, getsGraph()) },
  { name: "pointers_set", ...pointerAsset(A21, setsGraph()) },
  { name: "gating_minversion_20", ...pointerAsset({ version: "2.0" }, gatingGraph(0)) },
  { name: "gating_version_21_without_minversion", ...pointerAsset({ version: "2.1" }, gatingGraph(1)) },
  { name: "absent_array_length", ...pointerAsset(A21, absentLengthGraph(), { shapes: undefined, files: undefined, externalAssets: undefined, nodes: [{}], scenes: [{ nodes: [0] }], materials: undefined }) },
  { name: "animation_visible", ...animationAsset(A21, true) },
  { name: "animation_visible_gated", ...animationAsset({ version: "2.0" }, false) },
  { name: "math_clamp_edges", ...pointerAsset({ version: "2.0" }, clampGraph()) },
  { name: "math_inverse_edges", ...pointerAsset({ version: "2.0" }, inverseGraph()) },
  { name: "math_degenerate_inputs", ...pointerAsset({ version: "2.0" }, degenerateGraph()) },
  { name: "flow_default_socket", ...pointerAsset({ version: "2.0" }, flowDefaultGraph()) },
  { name: "flow_sequence_order", ...pointerAsset({ version: "2.0" }, sequenceOrderGraph()) },
  { name: "spec_deviations", ...specDeviationsAsset() },
  { name: "om_pointers", ...omPointersAsset({ version: "2.0" }) },
  { name: "om_animation_pointer", ...omAnimationAsset({ version: "2.0" }) }
];

// ---------------------------------------------------------------------------
// Write / check
// ---------------------------------------------------------------------------
const files = new Map();
const index = [];
for (const t of SUITE) {
  const dir = `gltf21/${t.name}`;
  const glbName = `${t.name}.glb`;
  files.set(`${dir}/glTF-Binary/${glbName}`, glb(t.json, t.bin));
  const oracle = {
    glbFileName: glbName,
    name: `gltf21/${t.name}`,
    tests: [{ name: `gltf21/${t.name}`, description: "", entryPoints: [], subTests: t.subTests }]
  };
  files.set(`${dir}/test-Json/${t.name}.json`, enc.encode(JSON.stringify(oracle, null, 2) + "\n"));
  index.push({ name: `gltf21/${t.name}`, variants: { "glTF-Binary": glbName, "test-Json": `${t.name}.json` } });
}
files.set("test-index.json", enc.encode(JSON.stringify(index, null, 2) + "\n"));
files.set("mathtests-index.json", enc.encode("[]\n"));

let drift = 0;
for (const [rel, bytes] of files) {
  const full = path.join(OUT, rel);
  if (check) {
    const cur = fs.existsSync(full) ? fs.readFileSync(full) : null;
    if (!cur || Buffer.compare(cur, Buffer.from(bytes)) !== 0) {
      console.error(`DRIFT ${rel}`);
      drift += 1;
    }
  } else {
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, bytes);
  }
}
if (check) {
  if (drift) process.exit(1);
  console.log(`gltf21 conformance suite up to date (${files.size} files).`);
} else {
  console.log(`wrote ${files.size} files under ${path.relative(ROOT, OUT)}`);
}
