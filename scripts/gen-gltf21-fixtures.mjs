#!/usr/bin/env node
// Deterministic generator for the engine-agnostic glTF 2.1 fixture set in
// fixtures/gltf-2.1/. Output is byte-identical on every run (no timestamps,
// no randomness). Plain geometry only, no KHR_interactivity, so any glTF
// 2.1 renderer can consume the files; manifest.json lists every file with
// its expectations. See docs/design/gltf-2.1.md for the manifest schema.
//
//   node scripts/gen-gltf21-fixtures.mjs            write fixtures/gltf-2.1/
//   node scripts/gen-gltf21-fixtures.mjs --out DIR  write elsewhere
//   node scripts/gen-gltf21-fixtures.mjs --check    exit 1 if the checked-in set differs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const GENERATOR = "gltf-interactivity gen-gltf21-fixtures";
const T_JSON = 0x4e4f534a;
const T_BIN = 0x004e4942;
const T_UNKNOWN = 0x58545845; // arbitrary non-JSON/BIN type

// ---------------------------------------------------------------------------
// byte helpers
// ---------------------------------------------------------------------------
const enc = new TextEncoder();
function typed(Ctor, values) {
  const a = new Ctor(values);
  return new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
}
const f32 = (v) => typed(Float32Array, v);
const i16 = (v) => typed(Int16Array, v);
const u16 = (v) => typed(Uint16Array, v);
const i8 = (v) => typed(Int8Array, v);
const u8 = (v) => Uint8Array.from(v);
function concat(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
const padTo = (bytes, n, fill = 0) => {
  const r = bytes.length % n;
  if (r === 0) return bytes;
  const out = new Uint8Array(bytes.length + (n - r));
  out.set(bytes);
  out.fill(fill, bytes.length);
  return out;
};
const pretty = (o) => enc.encode(JSON.stringify(o, null, 2) + "\n");
const compact = (o) => enc.encode(JSON.stringify(o));
const b64 = (bytes) => Buffer.from(bytes).toString("base64");
const dataUri = (bytes, mime = "application/octet-stream") => `data:${mime};base64,${b64(bytes)}`;

// GLBv2 (JSON padded with 0x20, BIN with 0x00; chunk lengths multiple of 4).
function glb2(chunks) {
  const body = chunks.map((c) => {
    const bytes = padTo(c.bytes, 4, c.type === T_JSON ? 0x20 : 0);
    const h = new Uint8Array(8);
    const v = new DataView(h.buffer);
    v.setUint32(0, bytes.length, true);
    v.setUint32(4, c.type, true);
    return concat([h, bytes]);
  });
  const total = 12 + body.reduce((n, b) => n + b.length, 0);
  const head = new Uint8Array(12);
  const v = new DataView(head.buffer);
  v.setUint32(0, 0x46546c67, true);
  v.setUint32(4, 2, true);
  v.setUint32(8, total, true);
  return concat([head, ...body]);
}

// GLBv3: u64 size header; chunk header = u32 type, u32 encoding, u64 length;
// 1..7 zero bytes of padding between chunks (NOT counted in chunkLength) so
// every chunk starts 8-byte aligned; no padding after the final chunk.
function glb3(chunks) {
  const parts = [];
  chunks.forEach((c, i) => {
    const h = new Uint8Array(16);
    const v = new DataView(h.buffer);
    v.setUint32(0, c.type, true);
    v.setUint32(4, c.encoding ?? 0, true);
    v.setBigUint64(8, BigInt(c.bytes.length), true);
    parts.push(h, c.bytes);
    if (i < chunks.length - 1) parts.push(new Uint8Array((8 - (c.bytes.length % 8)) % 8));
  });
  const total = 16 + parts.reduce((n, p) => n + p.length, 0);
  const head = new Uint8Array(16);
  const v = new DataView(head.buffer);
  v.setUint32(0, 0x46546c67, true);
  v.setUint32(4, 3, true);
  v.setBigUint64(8, BigInt(total), true);
  return concat([head, ...parts]);
}

// ---------------------------------------------------------------------------
// Document builder: one embedded buffer, helpers for views/accessors
// ---------------------------------------------------------------------------
const CT = { i8: 5120, u8: 5121, i16: 5122, u16: 5123, u32: 5125, f32: 5126 };

class Doc {
  constructor({ version = "2.1", minVersion = "2.1" } = {}) {
    this.parts = [];
    this.len = 0;
    this.json = { asset: { version, generator: GENERATOR } };
    if (minVersion) this.json.asset.minVersion = minVersion;
  }
  addView(bytes, extra = {}) {
    const pad = (4 - (this.len % 4)) % 4;
    if (pad) {
      this.parts.push(new Uint8Array(pad));
      this.len += pad;
    }
    const view = { buffer: 0, byteOffset: this.len, byteLength: bytes.length, ...extra };
    this.parts.push(bytes);
    this.len += bytes.length;
    (this.json.bufferViews ??= []).push(view);
    return this.json.bufferViews.length - 1;
  }
  addAccessor(acc) {
    (this.json.accessors ??= []).push(acc);
    return this.json.accessors.length - 1;
  }
  /** float32 POSITION accessor */
  addPositions(values, min, max) {
    const bv = this.addView(f32(values), { target: 34962 });
    return this.addAccessor({ bufferView: bv, componentType: CT.f32, count: values.length / 3, type: "VEC3", min, max });
  }
  addIndices16(values) {
    const bv = this.addView(u16(values), { target: 34963 });
    return this.addAccessor({ bufferView: bv, componentType: CT.u16, count: values.length, type: "SCALAR" });
  }
  push(key, obj) {
    (this.json[key] ??= []).push(obj);
    return this.json[key].length - 1;
  }
  bin() {
    return padTo(concat(this.parts), 4);
  }
  finishGltf(bufferUri = null) {
    const bin = this.bin();
    if (bin.length) this.json.buffers = [{ byteLength: bin.length, uri: bufferUri ?? dataUri(bin, "application/octet-stream") }];
    return pretty(this.json);
  }
}

const TRI_POS = [-0.5, -0.5, 0, 0.5, -0.5, 0, 0, 0.5, 0];
const TRI_MIN = [-0.5, -0.5, 0];
const TRI_MAX = [0.5, 0.5, 0];

function triangleDoc(opts) {
  const d = new Doc(opts);
  const pos = d.addPositions(TRI_POS, TRI_MIN, TRI_MAX);
  d.push("meshes", { name: "Triangle", primitives: [{ attributes: { POSITION: pos }, mode: 4 }] });
  return d;
}

const files = new Map(); // path -> Uint8Array
const manifest = [];
function add(file, bytes, valid, features, expect = {}, extra = {}) {
  files.set(file, bytes);
  manifest.push({ file, valid, features, expect, ...extra });
}

// ---------------------------------------------------------------------------
// GLB fixtures
// ---------------------------------------------------------------------------
{
  // glbv3-basic: JSON + BIN, implicit buffer 0 -> chunk 1; JSON length is not
  // a multiple of 8 so alignment padding after it is exercised.
  const d = triangleDoc();
  d.json.scenes = [{ nodes: [0] }];
  d.json.scene = 0;
  d.json.nodes = [{ name: "Triangle", mesh: 0 }];
  d.json.buffers = [{ byteLength: d.bin().length }];
  const bin = d.bin();
  let jsonBytes = compact(d.json);
  // Force a JSON length that is not a multiple of 8 (add spaces as needed).
  while (jsonBytes.length % 8 === 0) jsonBytes = concat([jsonBytes, enc.encode(" ")]);
  add(
    "glbv3-basic.glb",
    glb3([{ type: T_JSON, bytes: jsonBytes }, { type: T_BIN, bytes: bin }]),
    true,
    ["glbv3", "implicit-buffer-0", "chunk-padding"],
    {
      glbVersion: 3,
      chunkCount: 2,
      chunks: [
        { type: "JSON", encoding: 0, length: jsonBytes.length },
        { type: "BIN", encoding: 0, length: bin.length }
      ],
      buffers: [{ chunk: 1, length: bin.length }],
      meshes: [{ vertexCount: 3 }]
    }
  );
}

{
  // glbv3-multichunk: buffer 0 -> BIN chunk 1 (positions, 36 bytes: 36 % 8 = 4
  // so 4 bytes of padding), buffer 1 -> BIN chunk 2 (3 uint16 indices, 6 bytes
  // -> 2 bytes of padding), buffer 2 -> JSON chunk 3 (a second JSON chunk used
  // as buffer data, referenced from files[0]).
  const posBytes = f32(TRI_POS);
  const idxBytes = u16([0, 1, 2]);
  const secondJson = compact({ asset: { version: "2.1" }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: "FromSecondJsonChunk" }] });
  const json = {
    asset: { version: "2.1", minVersion: "2.1", generator: GENERATOR },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: "Triangle", mesh: 0 }],
    meshes: [{ name: "Triangle", primitives: [{ attributes: { POSITION: 0 }, indices: 1, mode: 4 }] }],
    accessors: [
      { bufferView: 0, componentType: CT.f32, count: 3, type: "VEC3", min: TRI_MIN, max: TRI_MAX },
      { bufferView: 1, componentType: CT.u16, count: 3, type: "SCALAR" }
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36, target: 34962 },
      { buffer: 1, byteOffset: 0, byteLength: 6, target: 34963 },
      { buffer: 2, byteOffset: 0, byteLength: secondJson.length }
    ],
    buffers: [
      { byteLength: 36, chunk: 1 },
      { byteLength: 6, chunk: 2 },
      { byteLength: secondJson.length, chunk: 3 }
    ],
    files: [{ name: "Embedded JSON asset", bufferView: 2, mimeType: "model/gltf+json" }]
  };
  add(
    "glbv3-multichunk.glb",
    glb3([
      { type: T_JSON, bytes: compact(json) },
      { type: T_BIN, bytes: posBytes },
      { type: T_BIN, bytes: idxBytes },
      { type: T_JSON, bytes: secondJson }
    ]),
    true,
    ["glbv3", "buffer.chunk", "multiple-bin-chunks", "multiple-json-chunks", "chunk-padding", "files-bufferView"],
    {
      glbVersion: 3,
      chunkCount: 4,
      chunks: [
        { type: "JSON", encoding: 0 },
        { type: "BIN", encoding: 0, length: 36 },
        { type: "BIN", encoding: 0, length: 6 },
        { type: "JSON", encoding: 0, length: secondJson.length }
      ],
      buffers: [
        { chunk: 1, length: 36 },
        { chunk: 2, length: 6 },
        { chunk: 3, length: secondJson.length }
      ],
      meshes: [{ vertexCount: 3, indexCount: 3 }]
    }
  );
}

{
  // glbv2-with-2.1-json: GLBv2 container carrying 2.1 JSON (container version
  // is independent of the glTF JSON version).
  const d = triangleDoc();
  d.json.scenes = [{ nodes: [0, 1] }];
  d.json.scene = 0;
  d.json.nodes = [
    { name: "Hidden", mesh: 0, visible: false },
    { name: "Shown", mesh: 0, visible: true, translation: [1, 0, 0] }
  ];
  d.json.buffers = [{ byteLength: d.bin().length }];
  add(
    "glbv2-with-2.1-json.glb",
    glb2([{ type: T_JSON, bytes: compact(d.json) }, { type: T_BIN, bytes: d.bin() }]),
    true,
    ["glbv2", "visible", "minVersion-2.1"],
    { glbVersion: 2, chunkCount: 2, nodeVisibility: { 0: false, 1: true } }
  );
}

{
  // glbv3-unknown-encoding: main JSON plain, but buffer 0's BIN chunk uses
  // encoding 0x1 -> loaders MUST refuse the referenced chunk.
  const d = triangleDoc();
  d.json.scenes = [{ nodes: [0] }];
  d.json.nodes = [{ mesh: 0 }];
  d.json.buffers = [{ byteLength: d.bin().length }];
  add(
    "glbv3-unknown-encoding.glb",
    glb3([{ type: T_JSON, bytes: compact(d.json) }, { type: T_BIN, encoding: 1, bytes: d.bin() }]),
    false,
    ["glbv3", "chunk-encoding"],
    {
      glbVersion: 3,
      chunkCount: 2,
      chunks: [
        { type: "JSON", encoding: 0 },
        { type: "BIN", encoding: 1 }
      ],
      errorSubstring: "unknown chunk encoding",
      gltfiDiagnostic: "G21085"
    }
  );
}

{
  // The main JSON chunk itself has an unknown encoding: whole file refused.
  const d = triangleDoc();
  d.json.buffers = [{ byteLength: d.bin().length }];
  add(
    "glbv3-unknown-encoding-main.glb",
    glb3([{ type: T_JSON, encoding: 2, bytes: compact(d.json) }, { type: T_BIN, bytes: d.bin() }]),
    false,
    ["glbv3", "chunk-encoding", "main-json"],
    { glbVersion: 3, chunkCount: 2, errorSubstring: "unknown chunk encoding" }
  );
}

{
  // An unknown-encoding chunk that nothing references is legal: loaders keep
  // it opaque and must not fail.
  const d = triangleDoc();
  d.json.scenes = [{ nodes: [0] }];
  d.json.nodes = [{ mesh: 0 }];
  d.json.buffers = [{ byteLength: d.bin().length }];
  add(
    "glbv3-unknown-encoding-unreferenced.glb",
    glb3([
      { type: T_JSON, bytes: compact(d.json) },
      { type: T_BIN, bytes: d.bin() },
      { type: T_UNKNOWN, encoding: 0x7, bytes: u8([1, 2, 3, 4, 5]) }
    ]),
    true,
    ["glbv3", "chunk-encoding", "unknown-chunk-type", "chunk-padding"],
    {
      glbVersion: 3,
      chunkCount: 3,
      chunks: [
        { type: "JSON", encoding: 0 },
        { type: "BIN", encoding: 0 },
        { type: "0x58545845", encoding: 7, length: 5 }
      ],
      meshes: [{ vertexCount: 3 }]
    }
  );
}

{
  // glbv3-non-json-first: v3 allows non-JSON chunks before the main JSON.
  // Buffer 0 therefore must use an explicit chunk index (the implicit rule
  // would point at chunk 1 = the JSON chunk).
  const d = triangleDoc();
  d.json.scenes = [{ nodes: [0] }];
  d.json.scene = 0;
  d.json.nodes = [{ mesh: 0 }];
  d.json.buffers = [{ byteLength: d.bin().length, chunk: 0 }];
  add(
    "glbv3-non-json-first.glb",
    glb3([{ type: T_BIN, bytes: d.bin() }, { type: T_JSON, bytes: compact(d.json) }]),
    true,
    ["glbv3", "buffer.chunk", "non-json-first"],
    {
      glbVersion: 3,
      chunkCount: 2,
      mainJsonChunkIndex: 1,
      chunks: [
        { type: "BIN", encoding: 0, length: d.bin().length },
        { type: "JSON", encoding: 0 }
      ],
      buffers: [{ chunk: 0, length: d.bin().length }],
      meshes: [{ vertexCount: 3 }]
    }
  );
}

// ---------------------------------------------------------------------------
// visible
// ---------------------------------------------------------------------------
function visibleDoc(minVersion) {
  const d = triangleDoc({ minVersion });
  // 0: hidden root with a child that is itself visible:true (still hidden)
  // 1: child of 0, visible:true
  // 2: plain visible root
  // 3: root whose `visible` is animated (STEP): true @0, false @1, true @2
  d.json.scene = 0;
  d.json.scenes = [{ nodes: [0, 2, 3] }];
  d.json.nodes = [
    { name: "HiddenParent", mesh: 0, visible: false, children: [1] },
    { name: "VisibleChildOfHidden", mesh: 0, visible: true, translation: [0, 1, 0] },
    { name: "VisibleRoot", mesh: 0, translation: [2, 0, 0] },
    { name: "Blinker", mesh: 0, visible: true, translation: [4, 0, 0] }
  ];
  const times = d.addView(f32([0, 1, 2]));
  const tIn = d.addAccessor({ bufferView: times, componentType: CT.f32, count: 3, type: "SCALAR", min: [0], max: [2] });
  const vals = d.addView(u8([1, 0, 1]));
  const tOut = d.addAccessor({ bufferView: vals, componentType: CT.u8, count: 3, type: "SCALAR" });
  d.json.animations = [
    {
      name: "Blink",
      samplers: [{ input: tIn, output: tOut, interpolation: "STEP" }],
      channels: [{ sampler: 0, target: { node: 3, path: "visible" } }]
    }
  ];
  return d;
}
add(
  "visible.gltf",
  visibleDoc("2.1").finishGltf(),
  true,
  ["visible", "minVersion-2.1", "animation-visible", "step-interpolation"],
  {
    nodeVisibility: { 0: false, 1: false, 2: true, 3: true },
    animation: {
      target: "/nodes/3/visible",
      interpolation: "STEP",
      samples: [
        { time: 0, visible: true },
        { time: 1, visible: false },
        { time: 2, visible: true }
      ]
    }
  }
);
add(
  "visible-no-minversion.gltf",
  visibleDoc(null).finishGltf(),
  true,
  ["visible", "no-minVersion", "forward-compat"],
  {
    // Without minVersion >= 2.1 `visible` and the `visible` animation path are
    // unrecognized and ignored: everything renders.
    nodeVisibility: { 0: true, 1: true, 2: true, 3: true },
    animationIgnored: true,
    gltfiWarnings: ["G21090", "G21091"]
  }
);

// ---------------------------------------------------------------------------
// emissive strength
// ---------------------------------------------------------------------------
{
  const mk = (minVersion) => {
    const d = triangleDoc({ minVersion });
    d.json.meshes[0].primitives[0].material = 0;
    d.json.materials = [
      { name: "Glow", emissiveFactor: [1, 0.5, 0], emissiveStrength: 5 },
      { name: "Plain", emissiveFactor: [0.2, 0.2, 0.2] }
    ];
    d.json.meshes.push({ name: "TrianglePlain", primitives: [{ attributes: { POSITION: 0 }, material: 1 }] });
    d.json.scene = 0;
    d.json.scenes = [{ nodes: [0, 1] }];
    d.json.nodes = [{ mesh: 0 }, { mesh: 1, translation: [1, 0, 0] }];
    return d;
  };
  add("emissive-strength.gltf", mk("2.1").finishGltf(), true, ["emissiveStrength", "minVersion-2.1"], {
    materials: { 0: { emissiveStrength: 5, effectiveEmissive: [5, 2.5, 0] }, 1: { effectiveEmissive: [0.2, 0.2, 0.2] } }
  });
  add("emissive-strength-no-minversion.gltf", mk(null).finishGltf(), true, ["emissiveStrength", "no-minVersion", "forward-compat"], {
    // emissiveStrength ignored => strength 1
    materials: { 0: { effectiveEmissive: [1, 0.5, 0] }, 1: { effectiveEmissive: [0.2, 0.2, 0.2] } },
    gltfiWarnings: ["G21092"]
  });
}

// ---------------------------------------------------------------------------
// quantized attributes (no KHR_mesh_quantization)
// ---------------------------------------------------------------------------
{
  const d = new Doc();
  // POSITION snorm16 VEC3 (6 bytes) padded to an 8-byte stride (stride must be a multiple of 4)
  const pos = new Int16Array([-32767, -32767, 0, 0, 32767, -32767, 0, 0, 0, 32767, 0, 0]);
  const posView = d.addView(new Uint8Array(pos.buffer), { byteStride: 8, target: 34962 });
  const posAcc = d.addAccessor({
    bufferView: posView, componentType: CT.i16, normalized: true, count: 3, type: "VEC3",
    min: [-32767, -32767, 0], max: [32767, 32767, 0]
  });
  // NORMAL snorm8 VEC3 (3 bytes) padded to a 4-byte stride
  const nrmView = d.addView(i8([0, 0, 127, 0, 0, 0, 127, 0, 0, 0, 127, 0]), { byteStride: 4, target: 34962 });
  const nrmAcc = d.addAccessor({ bufferView: nrmView, componentType: CT.i8, normalized: true, count: 3, type: "VEC3" });
  const uvView = d.addView(u16([0, 0, 65535, 0, 0, 65535]), { target: 34962 });
  const uvAcc = d.addAccessor({ bufferView: uvView, componentType: CT.u16, normalized: true, count: 3, type: "VEC2" });
  d.json.meshes = [{ name: "QuantizedTriangle", primitives: [{ attributes: { POSITION: posAcc, NORMAL: nrmAcc, TEXCOORD_0: uvAcc }, mode: 4 }] }];
  d.json.scene = 0;
  d.json.scenes = [{ nodes: [0] }];
  d.json.nodes = [{ mesh: 0 }];
  add("quantized.gltf", d.finishGltf(), true, ["quantized-attributes", "minVersion-2.1"], {
    meshes: [
      {
        vertexCount: 3,
        decoded: {
          POSITION: [[-1, -1, 0], [1, -1, 0], [0, 1, 0]],
          NORMAL: [[0, 0, 1], [0, 0, 1], [0, 0, 1]],
          TEXCOORD_0: [[0, 0], [1, 0], [0, 1]]
        },
        tolerance: 1e-4
      }
    ]
  });
}

// ---------------------------------------------------------------------------
// sparse TEXCOORD / COLOR indices
// ---------------------------------------------------------------------------
{
  const d = triangleDoc();
  const uvView = d.addView(f32([0, 0, 1, 0, 0, 1]), { target: 34962 });
  const uv = d.addAccessor({ bufferView: uvView, componentType: CT.f32, count: 3, type: "VEC2" });
  const colView = d.addView(f32([1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1]), { target: 34962 });
  const col = d.addAccessor({ bufferView: colView, componentType: CT.f32, count: 3, type: "VEC4" });
  Object.assign(d.json.meshes[0].primitives[0].attributes, { TEXCOORD_1: uv, COLOR_1: col });
  d.json.scene = 0;
  d.json.scenes = [{ nodes: [0] }];
  d.json.nodes = [{ mesh: 0 }];
  add("sparse-texcoord.gltf", d.finishGltf(), true, ["sparse-attribute-indices", "minVersion-2.1"], {
    meshes: [{ vertexCount: 3, attributes: ["POSITION", "TEXCOORD_1", "COLOR_1"], absentAttributes: ["TEXCOORD_0", "COLOR_0"] }]
  });
}

// ---------------------------------------------------------------------------
// WebP (2x2 lossless RGBA, generated once with libwebp via Pillow:
// red, green / blue, white; verified to decode with Pillow and ffmpeg)
// ---------------------------------------------------------------------------
const WEBP_2X2 = Buffer.from("UklGRiwAAABXRUJQVlA4TB8AAAAvAUAAAB8gEEjeHzqN+RcQFPwf3fxHZA/gBgwR/Q8BAA==", "base64");
{
  const d = triangleDoc();
  const uvView = d.addView(f32([0, 0, 1, 0, 0, 1]), { target: 34962 });
  const uv = d.addAccessor({ bufferView: uvView, componentType: CT.f32, count: 3, type: "VEC2" });
  d.json.meshes[0].primitives[0].attributes.TEXCOORD_0 = uv;
  d.json.meshes[0].primitives[0].material = 0;
  d.json.materials = [{ name: "WebpMat", pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }];
  d.json.textures = [{ sampler: 0, source: 0 }];
  d.json.samplers = [{ magFilter: 9728, minFilter: 9728 }];
  d.json.images = [{ name: "red-green-blue-white-2x2", mimeType: "image/webp", uri: dataUri(WEBP_2X2, "image/webp") }];
  d.json.scene = 0;
  d.json.scenes = [{ nodes: [0] }];
  d.json.nodes = [{ mesh: 0 }];
  add("webp.gltf", d.finishGltf(), true, ["webp", "minVersion-2.1"], {
    images: [{ mimeType: "image/webp", width: 2, height: 2, texels: [[255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255], [255, 255, 255, 255]] }]
  });
}

// ---------------------------------------------------------------------------
// unique IDs
// ---------------------------------------------------------------------------
function uidDoc(uniqueIds) {
  const d = triangleDoc();
  d.json.scene = 0;
  d.json.scenes = [{ nodes: [0] }];
  d.json.nodes = [
    { name: "Root", children: [1, 2] },
    { name: "Child A", mesh: 0 },
    { name: "Child B", mesh: 0, translation: [1, 0, 0] }
  ];
  d.json.uniqueIds = uniqueIds;
  return d;
}
add(
  "unique-ids.gltf",
  uidDoc({
    rootNode: { pointer: "/nodes/0" },
    "child-a_1": { pointer: "/nodes/1" },
    "Ünï cödé id": { pointer: "/nodes/2" },
    triangleMesh: { pointer: "/meshes/0" },
    positionAccessor: { pointer: "/accessors/0" }
  }).finishGltf(),
  true,
  ["uniqueIds"],
  { uniqueIds: { rootNode: "/nodes/0", "child-a_1": "/nodes/1", "Ünï cödé id": "/nodes/2", triangleMesh: "/meshes/0", positionAccessor: "/accessors/0" } }
);
add(
  "unique-ids-bad-chars.gltf",
  uidDoc({ "bad.id": { pointer: "/nodes/0" }, "ok": { pointer: "/nodes/1" } }).finishGltf(),
  false,
  ["uniqueIds"],
  { errorSubstring: "forbidden character", gltfiDiagnostic: "G21010" }
);
add(
  "unique-ids-bad-pointer.gltf",
  uidDoc({ missing: { pointer: "/nodes/99" } }).finishGltf(),
  false,
  ["uniqueIds"],
  { errorSubstring: "does not resolve", gltfiDiagnostic: "G21013" }
);

// ---------------------------------------------------------------------------
// shapes + bounding volumes
// ---------------------------------------------------------------------------
{
  const d = triangleDoc();
  // mesh 1: tetrahedron (convex, outward CCW winding) for convexMesh
  const tpos = d.addPositions([1, 1, 1, 1, -1, -1, -1, 1, -1, -1, -1, 1], [-1, -1, -1], [1, 1, 1]);
  const tidx = d.addIndices16([0, 1, 2, 0, 3, 1, 0, 2, 3, 1, 3, 2]);
  d.push("meshes", { name: "Tetrahedron", primitives: [{ attributes: { POSITION: tpos }, indices: tidx, mode: 4 }] });
  d.json.shapes = [
    { name: "box", type: "box", box: { size: [1, 2, 3] } },
    { name: "sphere", type: "sphere", sphere: { radius: 0.5 } },
    { name: "capsule", type: "capsule", capsule: { height: 1, radiusTop: 0.25, radiusBottom: 0.5 } },
    { name: "cylinder", type: "cylinder", cylinder: { height: 2, radiusTop: 0.5, radiusBottom: 0.5 } },
    { name: "plane", type: "plane", plane: { sizeX: 4, sizeZ: 4 } },
    { name: "mesh", type: "mesh", mesh: { mesh: 0 } },
    { name: "convexMesh", type: "convexMesh", convexMesh: { mesh: 1 } }
  ];
  d.json.scene = 0;
  d.json.scenes = [{ nodes: [0] }];
  d.json.nodes = [
    {
      name: "BoxVolume",
      mesh: 0,
      children: [1],
      boundingVolume: { shape: 0, translation: [0, 0.5, 0], scale: [1, 1, 1] }
    },
    {
      name: "SphereVolume",
      mesh: 1,
      translation: [3, 0, 0],
      rotation: [0, 0.7071068, 0, 0.7071068],
      scale: [2, 2, 2],
      boundingVolume: { shape: 1, translation: [0, 1, 0], rotation: [0, 0, 0.3826834, 0.9238795], scale: [1, 2, 1] }
    }
  ];
  add("shapes-bounding-volumes.gltf", d.finishGltf(), true, ["shapes", "boundingVolume"], {
    shapeTypes: ["box", "sphere", "capsule", "cylinder", "plane", "mesh", "convexMesh"],
    boundingVolumes: { 0: { shape: 0, type: "box" }, 1: { shape: 1, type: "sphere" } }
  });
}

// ---------------------------------------------------------------------------
// multi-scene (deprecated but valid)
// ---------------------------------------------------------------------------
{
  const d = triangleDoc();
  d.json.scene = 1;
  d.json.scenes = [{ name: "A", nodes: [0] }, { name: "B", nodes: [1] }];
  d.json.nodes = [{ name: "InSceneA", mesh: 0 }, { name: "InSceneB", mesh: 0, translation: [1, 0, 0] }];
  add("multi-scene.gltf", d.finishGltf(), true, ["multi-scene", "deprecated"], {
    defaultScene: 1,
    gltfiWarnings: ["G21070", "G21071"]
  });
}

// ---------------------------------------------------------------------------
// external assets (Appendix C reproduced faithfully)
// ---------------------------------------------------------------------------
const ASSET_A = {
  asset: { version: "2.1" },
  scene: 0,
  scenes: [{ nodes: [0] }],
  files: [
    { name: "File Ref. to Asset B", uri: "asset-b.glb", mimeType: "model/gltf-binary" },
    { name: "File Ref. to Asset C", uri: "asset-c.glb", mimeType: "model/gltf-binary" }
  ],
  externalAssets: [
    { name: "External Asset 1", file: 0 },
    { name: "External Asset 2", file: 1 }
  ],
  nodes: [
    { name: "Root Node A1", children: [1, 2, 3] },
    { name: "Node A1", externalAsset: 0 },
    { name: "Node A2", externalAsset: 0 },
    { name: "Node A3", externalAsset: 1 }
  ]
};
const ASSET_B = {
  asset: { version: "2.1" },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [{ name: "Root Node B1", children: [1, 2] }, { name: "Node B1" }, { name: "Node B2" }]
};
const ASSET_C = {
  asset: { version: "2.1" },
  scene: 0,
  scenes: [{ nodes: [0, 1] }],
  nodes: [{ name: "Root Node C1", children: [2] }, { name: "Root Node C2", children: [3] }, { name: "Node C1" }, { name: "Node C2" }]
};
const treeB = { name: "Root Node B1", children: [{ name: "Node B1" }, { name: "Node B2" }] };
const treeC = [
  { name: "Root Node C1", children: [{ name: "Node C1" }] },
  { name: "Root Node C2", children: [{ name: "Node C2" }] }
];
const expectedGraphA = {
  name: "Root Node A1",
  children: [
    { name: "Node A1", children: [treeB] },
    { name: "Node A2", children: [treeB] }, // distinct instance of the same external asset
    { name: "Node A3", children: treeC }
  ]
};
const bGlb = glb2([{ type: T_JSON, bytes: compact(ASSET_B) }]);
const cGlb = glb3([{ type: T_JSON, bytes: compact(ASSET_C) }]);

add("external-assets/asset-a.gltf", pretty(ASSET_A), true, ["externalAssets", "files", "appendix-c"], {
  sceneGraph: expectedGraphA,
  externalAssetInstances: 3
});
add("external-assets/asset-b.glb", bGlb, true, ["glbv2", "appendix-c"], { glbVersion: 2, chunkCount: 1 }, { role: "support" });
add("external-assets/asset-c.glb", cGlb, true, ["glbv3", "appendix-c"], { glbVersion: 3, chunkCount: 1 }, { role: "support" });

{
  // Asset A with B embedded via a bufferView (BIN chunk holds asset-b.glb) and
  // C embedded as a second JSON chunk (file -> bufferView -> buffer.chunk 2).
  const json = {
    ...ASSET_A,
    files: [
      { name: "File Ref. to Asset B", bufferView: 0, mimeType: "model/gltf-binary" },
      { name: "File Ref. to Asset C", bufferView: 1, mimeType: "model/gltf+json" }
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: bGlb.length },
      { buffer: 1, byteOffset: 0, byteLength: compact(ASSET_C).length }
    ],
    buffers: [{ byteLength: bGlb.length, chunk: 1 }, { byteLength: compact(ASSET_C).length, chunk: 2 }]
  };
  add(
    "external-assets/asset-a-embedded.glb",
    glb3([
      { type: T_JSON, bytes: compact(json) },
      { type: T_BIN, bytes: bGlb },
      { type: T_JSON, bytes: compact(ASSET_C) }
    ]),
    true,
    ["externalAssets", "files-bufferView", "glbv3", "multiple-json-chunks", "appendix-c"],
    { glbVersion: 3, chunkCount: 3, sceneGraph: expectedGraphA, externalAssetInstances: 3 }
  );
}

{
  // aliases: asset-d.gltf asks for "asset-d.bin" (which does not exist); the
  // parent's alias redirects that URI to files[1] (override.bin).
  const dd = triangleDoc();
  dd.json.scene = 0;
  dd.json.scenes = [{ nodes: [0] }];
  dd.json.nodes = [{ name: "Root Node D1", mesh: 0 }];
  const dBin = dd.bin();
  dd.json.buffers = [{ byteLength: dBin.length, uri: "asset-d.bin" }];
  const dJson = pretty(dd.json);
  const parent = {
    asset: { version: "2.1" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    files: [
      {
        name: "File Ref. to Asset D",
        uri: "asset-d.gltf",
        mimeType: "model/gltf+json",
        aliases: [{ alias: "asset-d.bin", file: 1 }]
      },
      { name: "Override buffer", uri: "override.bin", mimeType: "application/gltf-buffer" }
    ],
    externalAssets: [{ name: "External Asset D", file: 0 }],
    nodes: [{ name: "Root Node", children: [1] }, { name: "Node D", externalAsset: 0 }]
  };
  add("external-assets/asset-a-aliases.gltf", pretty(parent), true, ["externalAssets", "files", "aliases"], {
    sceneGraph: { name: "Root Node", children: [{ name: "Node D", children: [{ name: "Root Node D1", mesh: { vertexCount: 3 } }] }] },
    aliasResolution: { "asset-d.bin": "override.bin" }
  });
  add("external-assets/asset-d.gltf", dJson, true, ["buffer-uri"], { note: "References asset-d.bin, which intentionally does not exist; only valid via the parent's alias." }, { role: "support" });
  add("external-assets/override.bin", dBin, true, ["buffer-data"], {}, { role: "support" });
}

{
  const d = triangleDoc();
  d.json.scene = 0;
  d.json.scenes = [{ nodes: [0] }];
  d.json.files = [{ uri: "asset-b.glb", mimeType: "model/gltf-binary" }];
  d.json.externalAssets = [{ file: 0 }];
  d.json.nodes = [{ name: "Both", mesh: 0, externalAsset: 0 }];
  add("external-assets/external-asset-with-mesh.gltf", d.finishGltf(), false, ["externalAssets", "invalid"], {
    errorSubstring: "externalAsset and mesh",
    gltfiDiagnostic: "G21040"
  });
}

// ---------------------------------------------------------------------------
// output
// ---------------------------------------------------------------------------
export function generate() {
  const out = new Map(files);
  const entries = [...manifest].sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  out.set(
    "manifest.json",
    pretty({
      description: "Engine-agnostic glTF 2.1 fixtures. Generated by scripts/gen-gltf21-fixtures.mjs; do not edit.",
      specCommit: "895b1e2a5e0016ec371449a6ab320b0888a5af76",
      files: entries
    })
  );
  return out;
}

function main() {
  const args = process.argv.slice(2);
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "fixtures", "gltf-2.1");
  const outIdx = args.indexOf("--out");
  const outDir = outIdx >= 0 ? path.resolve(args[outIdx + 1]) : root;
  const result = generate();
  if (args.includes("--check")) {
    const diffs = [];
    for (const [rel, bytes] of result) {
      const p = path.join(outDir, rel);
      if (!fs.existsSync(p) || Buffer.compare(fs.readFileSync(p), Buffer.from(bytes)) !== 0) diffs.push(rel);
    }
    if (diffs.length) {
      console.error(`gltf-2.1 fixtures out of date: ${diffs.join(", ")}`);
      process.exit(1);
    }
    console.log(`gltf-2.1 fixtures up to date (${result.size} files)`);
    return;
  }
  for (const [rel, bytes] of result) {
    const p = path.join(outDir, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, bytes);
  }
  console.log(`wrote ${result.size} files to ${path.relative(process.cwd(), outDir) || "."}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
