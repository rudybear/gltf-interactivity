// Down-level a glTF 2.1 asset (asset.minVersion >= 2.1) to an equivalent
// glTF 2.0 + extensions document, and convert GLBv3 containers to GLBv2.
// See docs/design/gltf-2.1.md for the mapping table and open questions.

import {
  bufferChunkIndex,
  getBufferBytes,
  writeContainer,
  type Container,
  type GlbChunk
} from "./container.js";
import { minVersionAtLeast } from "./version.js";

const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;

export type DownlevelItemKind =
  /** Rewritten into a 2.0 equivalent. */
  | "converted"
  /** Left in place; harmless to 2.0 loaders (they ignore it) but not honored by them. */
  | "kept"
  /** Removed from the output. */
  | "dropped"
  /** Cannot be represented in 2.0 and was not fixed up; a 2.0 loader will misbehave. */
  | "unsupported";

export type DownlevelItem = {
  code: string;
  kind: DownlevelItemKind;
  /** JSON pointer to the (input) location. */
  pointer: string;
  message: string;
};

export type DownlevelOptions = {
  /**
   * Source container; enables `bufferBytes` in the result and chunk resolution
   * through `bufferUri`.
   */
  container?: Container;
  /**
   * When provided (together with `container`), every GLB-stored buffer
   * (buffer.chunk or the implicit buffer 0) is rewritten to
   * `uri = bufferUri(index, bytes)` and `chunk` is removed. Return a data:
   * URI or a blob/file name the caller will serve.
   */
  bufferUri?: (bufferIndex: number, bytes: Uint8Array) => string;
};

export type DownlevelResult = {
  json: any;
  items: DownlevelItem[];
  /** Per-buffer bytes for GLB-stored buffers (only with `container`), keyed by buffer index. */
  bufferBytes: Map<number, Uint8Array>;
  /** Whether 2.1 core features were active (asset.minVersion >= 2.1) in the input. */
  featuresActive: boolean;
};

// glTF 2.0 core attribute component types (componentType, normalized).
const FLOAT = 5126;
const UBYTE = 5121;
const USHORT = 5123;

function isCore20Attribute(semantic: string, accessor: any): boolean {
  if (!accessor || typeof accessor !== "object") {
    return true; // unresolvable: not our problem here
  }
  const ct = accessor.componentType;
  const norm = accessor.normalized === true;
  if (semantic === "POSITION" || semantic === "NORMAL" || semantic === "TANGENT") {
    return ct === FLOAT;
  }
  if (/^TEXCOORD_/.test(semantic)) {
    return ct === FLOAT || ((ct === UBYTE || ct === USHORT) && norm);
  }
  return true; // COLOR/JOINTS/WEIGHTS/custom: no 2.1 widening
}

export type QuantizedAttribute = { pointer: string; semantic: string; accessor: number };

/** Mesh attributes (incl. morph targets) whose accessor types need 2.1 or KHR_mesh_quantization. */
export function findQuantizedAttributes(json: any): QuantizedAttribute[] {
  const out: QuantizedAttribute[] = [];
  const accessors = json?.accessors ?? [];
  const meshes = Array.isArray(json?.meshes) ? json.meshes : [];
  const check = (attrs: any, base: string) => {
    if (!attrs || typeof attrs !== "object") return;
    for (const [semantic, idx] of Object.entries(attrs)) {
      if (typeof idx === "number" && !isCore20Attribute(semantic, accessors[idx])) {
        out.push({ pointer: `${base}/${semantic}`, semantic, accessor: idx });
      }
    }
  };
  meshes.forEach((mesh: any, mi: number) => {
    (Array.isArray(mesh?.primitives) ? mesh.primitives : []).forEach((prim: any, pi: number) => {
      check(prim?.attributes, `/meshes/${mi}/primitives/${pi}/attributes`);
      (Array.isArray(prim?.targets) ? prim.targets : []).forEach((t: any, ti: number) =>
        check(t, `/meshes/${mi}/primitives/${pi}/targets/${ti}`)
      );
    });
  });
  return out;
}

export type SparseIndexedAttribute = { pointer: string; semantic: string };

/** TEXCOORD_n / COLOR_n present without n-1 (legal only when minVersion >= 2.1). */
export function findSparseIndexedAttributes(json: any): SparseIndexedAttribute[] {
  const out: SparseIndexedAttribute[] = [];
  (Array.isArray(json?.meshes) ? json.meshes : []).forEach((mesh: any, mi: number) => {
    (Array.isArray(mesh?.primitives) ? mesh.primitives : []).forEach((prim: any, pi: number) => {
      const attrs = prim?.attributes;
      if (!attrs || typeof attrs !== "object") return;
      for (const name of Object.keys(attrs)) {
        const m = /^(TEXCOORD|COLOR)_([1-9][0-9]{0,8})$/.exec(name);
        if (m && !(`${m[1]}_${Number(m[2]) - 1}` in attrs)) {
          out.push({ pointer: `/meshes/${mi}/primitives/${pi}/attributes/${name}`, semantic: name });
        }
      }
    });
  });
  return out;
}

function addExtension(json: any, name: string, required: boolean): void {
  json.extensionsUsed = Array.isArray(json.extensionsUsed) ? json.extensionsUsed : [];
  if (!json.extensionsUsed.includes(name)) json.extensionsUsed.push(name);
  if (required) {
    json.extensionsRequired = Array.isArray(json.extensionsRequired) ? json.extensionsRequired : [];
    if (!json.extensionsRequired.includes(name)) json.extensionsRequired.push(name);
  }
}

function ensureExtensions(obj: any): any {
  if (!obj.extensions || typeof obj.extensions !== "object") obj.extensions = {};
  return obj.extensions;
}

/**
 * Down-level to glTF 2.0 (+ extensions). Never mutates `json`. 2.1 features
 * are converted only if `asset.minVersion >= "2.1"`; otherwise they are
 * unrecognized (forward-compat rules) and left untouched.
 */
export function downlevelTo20(input: any, opts: DownlevelOptions = {}): DownlevelResult {
  const json: any = structuredClone(input);
  const items: DownlevelItem[] = [];
  const bufferBytes = new Map<number, Uint8Array>();
  const featuresActive = minVersionAtLeast(input, "2.1");

  if (featuresActive) {
    // --- node.visible -> KHR_node_visibility -------------------------------
    const animatedVisible = new Set<number>();
    for (const anim of Array.isArray(json.animations) ? json.animations : []) {
      for (const ch of Array.isArray(anim?.channels) ? anim.channels : []) {
        if (ch?.target?.path === "visible" && typeof ch.target.node === "number") {
          animatedVisible.add(ch.target.node);
        }
      }
    }
    (Array.isArray(json.nodes) ? json.nodes : []).forEach((node: any, ni: number) => {
      if (!node || typeof node !== "object") return;
      const hasVisible = typeof node.visible === "boolean";
      if (hasVisible) {
        const visible = node.visible as boolean;
        delete node.visible;
        if (!visible || animatedVisible.has(ni)) {
          ensureExtensions(node).KHR_node_visibility = { visible };
          addExtension(json, "KHR_node_visibility", false);
        }
        items.push({
          code: "visible",
          kind: "converted",
          pointer: `/nodes/${ni}/visible`,
          message: "node.visible -> extensions.KHR_node_visibility.visible"
        });
      } else if (animatedVisible.has(ni)) {
        ensureExtensions(node).KHR_node_visibility = { visible: true };
        addExtension(json, "KHR_node_visibility", false);
      }
    });

    // --- animation channels targeting `visible` -> KHR_animation_pointer ---
    (Array.isArray(json.animations) ? json.animations : []).forEach((anim: any, ai: number) => {
      (Array.isArray(anim?.channels) ? anim.channels : []).forEach((ch: any, ci: number) => {
        if (ch?.target?.path !== "visible") return;
        const node = ch.target.node;
        ch.target = {
          path: "pointer",
          extensions: { KHR_animation_pointer: { pointer: `/nodes/${node}/extensions/KHR_node_visibility/visible` } }
        };
        addExtension(json, "KHR_animation_pointer", false);
        items.push({
          code: "visible-animation",
          kind: "converted",
          pointer: `/animations/${ai}/channels/${ci}/target`,
          message: "animation target `visible` -> KHR_animation_pointer /nodes/N/extensions/KHR_node_visibility/visible"
        });
      });
    });

    // --- material.emissiveStrength -> KHR_materials_emissive_strength ------
    (Array.isArray(json.materials) ? json.materials : []).forEach((mat: any, mi: number) => {
      if (!mat || typeof mat !== "object" || typeof mat.emissiveStrength !== "number") return;
      const strength = mat.emissiveStrength as number;
      delete mat.emissiveStrength;
      if (strength !== 1) {
        ensureExtensions(mat).KHR_materials_emissive_strength = { emissiveStrength: strength };
        addExtension(json, "KHR_materials_emissive_strength", false);
      }
      items.push({
        code: "emissive-strength",
        kind: "converted",
        pointer: `/materials/${mi}/emissiveStrength`,
        message: "material.emissiveStrength -> KHR_materials_emissive_strength"
      });
    });

    // --- image/webp -> EXT_texture_webp ------------------------------------
    const images: any[] = Array.isArray(json.images) ? json.images : [];
    (Array.isArray(json.textures) ? json.textures : []).forEach((tex: any, ti: number) => {
      if (!tex || typeof tex.source !== "number") return;
      if (images[tex.source]?.mimeType !== "image/webp") return;
      const source = tex.source;
      delete tex.source;
      ensureExtensions(tex).EXT_texture_webp = { source };
      // No PNG/JPEG fallback exists, so the extension is required.
      addExtension(json, "EXT_texture_webp", true);
      items.push({
        code: "webp",
        kind: "converted",
        pointer: `/textures/${ti}/source`,
        message: "WebP texture source moved to EXT_texture_webp (no fallback; extension marked required)"
      });
    });

    // --- quantized attributes -> KHR_mesh_quantization ---------------------
    const quantized = findQuantizedAttributes(json);
    if (quantized.length > 0) {
      addExtension(json, "KHR_mesh_quantization", true);
      items.push({
        code: "quantized",
        kind: "converted",
        pointer: quantized[0].pointer,
        message: `${quantized.length} quantized attribute(s); KHR_mesh_quantization added to extensionsUsed/extensionsRequired`
      });
    }

    for (const s of findSparseIndexedAttributes(json)) {
      items.push({
        code: "sparse-indexed-attribute",
        kind: "unsupported",
        pointer: s.pointer,
        message: `${s.semantic} is present without the preceding index; glTF 2.0 forbids gaps and most 2.0 loaders will not map it`
      });
    }
  } else {
    if ((Array.isArray(json.nodes) ? json.nodes : []).some((n: any) => n && "visible" in n)) {
      items.push({
        code: "visible",
        kind: "kept",
        pointer: "/nodes",
        message: "node.visible present but asset.minVersion < 2.1; property is ignored, left as-is"
      });
    }
  }

  // --- 2.1-only constructs that 2.0 loaders ignore -------------------------
  for (const key of ["files", "externalAssets", "uniqueIds", "shapes"]) {
    if (json[key] !== undefined) {
      items.push({
        code: key,
        kind: "kept",
        pointer: `/${key}`,
        message: `top-level ${key} kept; ignored by glTF 2.0 loaders`
      });
    }
  }
  (Array.isArray(json.nodes) ? json.nodes : []).forEach((node: any, ni: number) => {
    if (node?.externalAsset !== undefined) {
      items.push({
        code: "externalAsset",
        kind: "unsupported",
        pointer: `/nodes/${ni}/externalAsset`,
        message: "external asset instance is not composed by glTF 2.0 loaders; its content will be absent"
      });
    }
    if (node?.boundingVolume !== undefined) {
      items.push({
        code: "boundingVolume",
        kind: "kept",
        pointer: `/nodes/${ni}/boundingVolume`,
        message: "boundingVolume kept; ignored by glTF 2.0 loaders"
      });
    }
  });
  if (Array.isArray(json.scenes) && json.scenes.length > 1) {
    items.push({
      code: "multi-scene",
      kind: "kept",
      pointer: "/scenes",
      message: "multiple scenes (deprecated in 2.1) kept; valid in 2.0"
    });
  }

  // --- buffer.chunk resolution --------------------------------------------
  const buffers: any[] = Array.isArray(json.buffers) ? json.buffers : [];
  buffers.forEach((buffer: any, bi: number) => {
    if (!buffer || typeof buffer !== "object") return;
    const hasChunk = bufferChunkIndex(input, bi) !== undefined;
    if (!hasChunk) return;
    const explicit = typeof buffer.chunk === "number";
    if (!opts.container) {
      if (explicit) {
        items.push({
          code: "buffer-chunk",
          kind: "unsupported",
          pointer: `/buffers/${bi}/chunk`,
          message: "buffer.chunk is not understood by glTF 2.0 loaders; pass `container` (+ `bufferUri`) to resolve it"
        });
      }
      return;
    }
    const bytes = getBufferBytes(opts.container, bi);
    if (!bytes) return;
    bufferBytes.set(bi, bytes);
    if (opts.bufferUri) {
      buffer.uri = opts.bufferUri(bi, bytes);
      delete buffer.chunk;
      items.push({
        code: "buffer-chunk",
        kind: "converted",
        pointer: `/buffers/${bi}/chunk`,
        message: "GLB-stored buffer rewritten to a uri"
      });
    } else if (explicit) {
      items.push({
        code: "buffer-chunk",
        kind: "unsupported",
        pointer: `/buffers/${bi}/chunk`,
        message: "buffer.chunk left in place (no `bufferUri` supplied); use bufferBytes to rewrite it"
      });
    }
  });

  // --- asset version -------------------------------------------------------
  json.asset = json.asset && typeof json.asset === "object" ? json.asset : {};
  json.asset.version = "2.0";
  delete json.asset.minVersion;

  return { json, items, bufferBytes, featuresActive };
}

// ---------------------------------------------------------------------------
// GLBv3 -> GLBv2
// ---------------------------------------------------------------------------

export type GlbV3ToV2Result = {
  bytes: Uint8Array;
  json: any;
  /** Chunks that were not referenced by any buffer and therefore dropped. */
  droppedChunks: number[];
};

const MAX_GLBV2 = 0xffffffff - 3; // 2^32 - 4: GLBv2 total length limit

/**
 * Convert a GLBv3 container to GLBv2 for the common case: every referenced
 * chunk plainly encoded and the result under 4 GiB. All GLB-stored buffers
 * (explicit `chunk` or implicit buffer 0) are merged into one BIN chunk
 * (each 8-byte aligned), bufferViews are rewritten to the merged buffer, and
 * the merged buffer becomes buffers[0] (URI-backed buffers follow). The
 * glTF JSON is otherwise unchanged (asset.version is NOT altered; compose
 * with downlevelTo20 for that). A `file`/bufferView that pointed into a
 * JSON chunk keeps working because that chunk's bytes become buffer data.
 */
export function convertGlbV3ToV2(container: Container): GlbV3ToV2Result {
  if (container.kind !== "glb") {
    throw new Error("convertGlbV3ToV2: input is not a GLB container.");
  }
  const json: any = structuredClone(container.json);
  const buffers: any[] = Array.isArray(json.buffers) ? json.buffers : [];
  const parts: Array<{ oldIndex: number; bytes: Uint8Array; offset: number }> = [];
  let merged = 0;
  const used = new Set<number>();
  for (let i = 0; i < buffers.length; i += 1) {
    const ci = bufferChunkIndex(container.json, i);
    if (ci === undefined) continue;
    const bytes = getBufferBytes(container, i)!; // throws on unknown encoding / missing chunk
    used.add(ci);
    merged = Math.ceil(merged / 8) * 8;
    parts.push({ oldIndex: i, bytes, offset: merged });
    merged += bytes.length;
  }

  const droppedChunks = container.chunks
    .map((_, i) => i)
    .filter((i) => i !== container.jsonChunkIndex && !used.has(i));

  // Renumber: merged buffer first (if any), then URI buffers in original order.
  const newBuffers: any[] = [];
  const remap = new Map<number, { index: number; delta: number }>();
  if (parts.length > 0) {
    const mergedBuffer: any = { byteLength: merged };
    newBuffers.push(mergedBuffer);
    for (const p of parts) {
      remap.set(p.oldIndex, { index: 0, delta: p.offset });
    }
  }
  buffers.forEach((b, i) => {
    if (!remap.has(i)) {
      remap.set(i, { index: newBuffers.length, delta: 0 });
      newBuffers.push(b);
    }
  });
  for (const bv of Array.isArray(json.bufferViews) ? json.bufferViews : []) {
    const r = typeof bv?.buffer === "number" ? remap.get(bv.buffer) : undefined;
    if (r) {
      bv.buffer = r.index;
      bv.byteOffset = (bv.byteOffset ?? 0) + r.delta;
    }
  }
  if (newBuffers.length > 0) json.buffers = newBuffers;
  else delete json.buffers;

  const binBytes = new Uint8Array(Math.ceil(merged / 4) * 4);
  for (const p of parts) binBytes.set(p.bytes, p.offset);

  const jsonText = JSON.stringify(json);
  const chunks: GlbChunk[] = [{ type: CHUNK_JSON, bytes: new Uint8Array(0) }];
  if (parts.length > 0) chunks.push({ type: CHUNK_BIN, bytes: binBytes });
  const total = 12 + 8 + Math.ceil(new TextEncoder().encode(jsonText).length / 4) * 4 + (parts.length ? 8 + binBytes.length : 0);
  if (total > MAX_GLBV2) {
    throw new Error(`convertGlbV3ToV2: result (${total} bytes) exceeds the GLBv2 4 GiB limit.`);
  }
  const bytes = writeContainer({
    kind: "glb",
    glbVersion: 2,
    chunks,
    jsonChunkIndex: 0,
    jsonText,
    json
  }) as Uint8Array;
  return { bytes, json, droppedChunks };
}
