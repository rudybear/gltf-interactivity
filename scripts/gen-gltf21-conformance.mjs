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
    g.checkGet("/animations.length absent (generic path)", "/animations.length", "int", { valid: false });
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

const SUITE = [
  { name: "pointers_get", ...pointerAsset(A21, getsGraph()) },
  { name: "pointers_set", ...pointerAsset(A21, setsGraph()) },
  { name: "gating_minversion_20", ...pointerAsset({ version: "2.0" }, gatingGraph(0)) },
  { name: "gating_version_21_without_minversion", ...pointerAsset({ version: "2.1" }, gatingGraph(1)) },
  { name: "absent_array_length", ...pointerAsset(A21, absentLengthGraph(), { shapes: undefined, files: undefined, externalAssets: undefined, nodes: [{}], scenes: [{ nodes: [0] }], materials: undefined }) },
  { name: "animation_visible", ...animationAsset(A21, true) },
  { name: "animation_visible_gated", ...animationAsset({ version: "2.0" }, false) }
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
