// glTF 2.1 Object Model additions (draft-2.1 ObjectModel.adoc, see
// docs/design/gltf-2.1.md "P1"): the pointer families that became core in
// glTF 2.1 and the gating/default/read-only rules the interpreter and every
// compiled runtime share. Environment-neutral; the Lua/Python/C#/GDScript
// runtimes carry line-for-line ports of this file (pointer.lua / pointer.py /
// Pointer.cs / pointer.gd), so keep the rules below simple and table-driven.
//
// Gating (forward compatibility): only the PROMOTED core properties
// (`/nodes/{}/visible`, `/materials/{}/emissiveStrength`) resolve ONLY when
// the asset's `asset.minVersion` is >= 2.1 (`asset.version` alone never
// activates anything); otherwise pointer/get reports isValid=false and
// pointer/set / pointer/interpolate take the `err` flow. The structural 2.1
// pointers (boundingVolume, shapes, files, externalAssets) have no minVersion
// rule in the spec (a 2.0-only client just ignores those JSON properties), so
// they resolve whenever the underlying JSON exists.
//
// Spec gap (draft-2.1 ObjectModel has no core `/nodes/{}/visible` or
// `/materials/{}/emissiveStrength` row although Specification.adoc defines
// both properties): we add them as mutable core pointers (bool default true /
// float default 1) and keep the KHR_node_visibility /
// KHR_materials_emissive_strength extension pointers working. When both forms
// exist on a node the effective visibility is `core && extension`
// (effectiveNodeVisible below).

export type Core21Type = "bool" | "int" | "float" | "float3" | "float4" | "ref";

export type Core21PointerInfo = {
  type: Core21Type;
  readOnly: boolean;
  // True only for the promoted core properties (`visible`, `emissiveStrength`),
  // which resolve only when asset.minVersion >= 2.1. The structural pointers
  // (boundingVolume, shapes, files, externalAssets) resolve whenever the JSON exists.
  gated: boolean;
};

export type Core21Result = {
  type: Core21Type;
  readOnly: boolean;
  // Raw value: boolean | number | number[] | string (a "/collection/index"
  // reference, or "" for a null reference). Meaningless when !isValid.
  value: unknown;
  isValid: boolean;
};

// Parses "<major>.<minor>" (glTF version grammar); null when malformed.
export function parseGltfVersion(text: unknown): [number, number] | null {
  if (typeof text !== "string") {
    return null;
  }
  const match = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/.exec(text);
  return match ? [Number(match[1]), Number(match[2])] : null;
}

// True when `asset.minVersion` is present, well-formed and >= 2.1.
export function core21Active(gltf: any): boolean {
  const min = parseGltfVersion(gltf?.asset?.minVersion);
  return min !== null && (min[0] > 2 || (min[0] === 2 && min[1] >= 1));
}

// Value of the `/extensions/KHR_interactivity/asset/{majorVersion,minorVersion}`
// virtual pointers. KHR_interactivity "Asset Capabilities": the value is the
// minimum of the asset's glTF `version` and the maximum version this
// implementation supports (2.1). Absent/unparseable/below-2.0 `version` -> 2.0.
export function assetCapabilityVersion(gltf: any): { major: number; minor: number } {
  const v = parseGltfVersion(gltf?.asset?.version);
  if (v !== null && (v[0] > 2 || (v[0] === 2 && v[1] >= 1))) {
    return { major: 2, minor: 1 };
  }
  return { major: 2, minor: 0 };
}

import { memoizeByString, pointerTokens } from "./pointer-memo.js";

type ShapeParam = { group: string; prop: string; type: Core21Type; def: number[] | number | null };

const SHAPE_PARAMS: ShapeParam[] = [
  { group: "box", prop: "size", type: "float3", def: [1, 1, 1] },
  { group: "capsule", prop: "height", type: "float", def: 1 },
  { group: "capsule", prop: "radiusBottom", type: "float", def: 0.5 },
  { group: "capsule", prop: "radiusTop", type: "float", def: 0.5 },
  { group: "cylinder", prop: "height", type: "float", def: 2 },
  { group: "cylinder", prop: "radiusBottom", type: "float", def: 0.5 },
  { group: "cylinder", prop: "radiusTop", type: "float", def: 0.5 },
  // plane extents have no default (absent == infinite): the pointer only
  // resolves while the property is explicitly present.
  { group: "plane", prop: "sizeX", type: "float", def: null },
  { group: "plane", prop: "sizeZ", type: "float", def: null },
  { group: "sphere", prop: "radius", type: "float", def: 0.5 }
];

const BOUNDING_PARAMS: Record<string, { type: Core21Type; def: number[] }> = {
  translation: { type: "float3", def: [0, 0, 0] },
  rotation: { type: "float4", def: [0, 0, 0, 1] },
  scale: { type: "float3", def: [1, 1, 1] }
};

type Parsed =
  | { kind: "nodeVisible"; node: number }
  | { kind: "emissiveStrength"; material: number }
  | { kind: "bounding"; node: number; prop: string }
  | { kind: "shape"; shape: number; param: ShapeParam }
  | { kind: "length"; collection: string }
  | { kind: "ref"; collection: string; index: number }
  | { kind: "externalAssetFile"; index: number }
  | { kind: "nodeExternalAsset"; node: number };

const INDEX = /^\d+$/;

// Pure function of the pointer text, so memoized (pointer-memo.ts); the
// Parsed result is frozen and shared.
const parse = memoizeByString((resolved: string): Parsed | null => {
  const p = parseUncached(resolved);
  return p ? Object.freeze(p) : null;
});

function parseUncached(resolved: string): Parsed | null {
  const t = pointerTokens(resolved);
  const [a, b, c, d] = t;
  if (t.length === 1) {
    if (a === "externalAssets.length" || a === "files.length" || a === "shapes.length") {
      return { kind: "length", collection: a.slice(0, -".length".length) };
    }
    return null;
  }
  if (t.length === 2 && INDEX.test(b) && (a === "externalAssets" || a === "files" || a === "shapes")) {
    return { kind: "ref", collection: a, index: Number(b) };
  }
  if (a === "nodes" && INDEX.test(b ?? "")) {
    if (t.length === 3 && c === "visible") {
      return { kind: "nodeVisible", node: Number(b) };
    }
    if (t.length === 3 && c === "externalAsset") {
      return { kind: "nodeExternalAsset", node: Number(b) };
    }
    if (t.length === 4 && c === "boundingVolume" && d in BOUNDING_PARAMS) {
      return { kind: "bounding", node: Number(b), prop: d };
    }
    return null;
  }
  if (a === "materials" && INDEX.test(b ?? "") && t.length === 3 && c === "emissiveStrength") {
    return { kind: "emissiveStrength", material: Number(b) };
  }
  if (a === "externalAssets" && INDEX.test(b ?? "") && t.length === 3 && c === "file") {
    return { kind: "externalAssetFile", index: Number(b) };
  }
  if (a === "shapes" && INDEX.test(b ?? "") && t.length === 4) {
    const param = SHAPE_PARAMS.find((p) => p.group === c && p.prop === d);
    if (param) {
      return { kind: "shape", shape: Number(b), param };
    }
  }
  return null;
}

function infoOf(p: Parsed): Core21PointerInfo {
  switch (p.kind) {
    case "nodeVisible":
      return { type: "bool", readOnly: false, gated: true };
    case "emissiveStrength":
      return { type: "float", readOnly: false, gated: true };
    case "bounding":
      return { type: BOUNDING_PARAMS[p.prop].type, readOnly: false, gated: false };
    case "shape":
      return { type: p.param.type, readOnly: false, gated: false };
    case "length":
      return { type: "int", readOnly: true, gated: false };
    default:
      return { type: "ref", readOnly: true, gated: false };
  }
}

// Static (asset-independent) description of a glTF 2.1 core pointer, or null
// when `resolved` is not one of them. Used by canWritePointer / validation.
export function core21PointerInfo(resolved: string): Core21PointerInfo | null {
  const p = parse(resolved);
  return p ? infoOf(p) : null;
}

export function isCore21Pointer(resolved: string): boolean {
  return parse(resolved) !== null;
}

function isNumberArray(v: unknown, n: number): v is number[] {
  return Array.isArray(v) && v.length === n && v.every((x) => typeof x === "number" && Number.isFinite(x));
}

// Resolves a glTF 2.1 core pointer against the (cloned, live) glTF JSON.
// Returns null when `resolved` is not a 2.1 core pointer (caller falls
// through to the generic resolver); otherwise a result that is invalid
// whenever the asset is not 2.1-active or the target does not exist.
export function resolveCore21Pointer(gltf: any, resolved: string): Core21Result | null {
  const p = parse(resolved);
  if (!p) {
    return null;
  }
  const info = infoOf(p);
  const bad: Core21Result = { ...info, value: undefined, isValid: false };
  if (!gltf || (info.gated && !core21Active(gltf))) {
    return bad;
  }
  const ok = (value: unknown): Core21Result => ({ ...info, value, isValid: true });
  switch (p.kind) {
    case "nodeVisible": {
      const node = gltf.nodes?.[p.node];
      if (!node || typeof node !== "object") {
        return bad;
      }
      return ok(typeof node.visible === "boolean" ? node.visible : true);
    }
    case "emissiveStrength": {
      const mat = gltf.materials?.[p.material];
      if (!mat || typeof mat !== "object") {
        return bad;
      }
      return ok(typeof mat.emissiveStrength === "number" ? mat.emissiveStrength : 1);
    }
    case "bounding": {
      const bv = gltf.nodes?.[p.node]?.boundingVolume;
      if (!bv || typeof bv !== "object") {
        return bad;
      }
      const spec = BOUNDING_PARAMS[p.prop];
      const raw = bv[p.prop];
      return ok(isNumberArray(raw, spec.def.length) ? raw : [...spec.def]);
    }
    case "shape": {
      const shape = gltf.shapes?.[p.shape];
      if (!shape || typeof shape !== "object" || shape.type !== p.param.group) {
        return bad;
      }
      const raw = shape[p.param.group]?.[p.param.prop];
      if (p.param.type === "float3") {
        return ok(isNumberArray(raw, 3) ? raw : [...(p.param.def as number[])]);
      }
      if (typeof raw === "number") {
        return ok(raw);
      }
      return p.param.def === null ? bad : ok(p.param.def);
    }
    case "length": {
      // Same as the generic `/x.length` path (e.g. `/animations.length`): an
      // absent array makes the pointer invalid.
      const arr = gltf[p.collection];
      return Array.isArray(arr) ? ok(arr.length) : bad;
    }
    case "ref": {
      const el = gltf[p.collection]?.[p.index];
      return el && typeof el === "object" ? ok(`/${p.collection}/${p.index}`) : bad;
    }
    case "externalAssetFile": {
      const el = gltf.externalAssets?.[p.index];
      if (!el || typeof el !== "object" || !Number.isInteger(el.file) || !gltf.files?.[el.file]) {
        return bad;
      }
      return ok(`/files/${el.file}`);
    }
    case "nodeExternalAsset": {
      const node = gltf.nodes?.[p.node];
      if (!node || typeof node !== "object") {
        return bad;
      }
      return ok(Number.isInteger(node.externalAsset) ? `/externalAssets/${node.externalAsset}` : "");
    }
  }
}

// Effective node visibility for hosts: the 2.1 core `visible` property AND
// the KHR_node_visibility extension flag (each defaults to true). The core
// flag only counts when the asset is 2.1-active.
export function effectiveNodeVisible(gltf: any, nodeIndex: number): boolean {
  const node = gltf?.nodes?.[nodeIndex];
  if (!node) {
    return true;
  }
  const ext = node.extensions?.KHR_node_visibility?.visible;
  const core = core21Active(gltf) && typeof node.visible === "boolean" ? node.visible : true;
  return core && (typeof ext === "boolean" ? ext : true);
}
