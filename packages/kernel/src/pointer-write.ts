// pointer/set + pointer/interpolate target validation, shared by the
// interpreter and @gltfi/runtime-lib (whose pointer resolvers are separate
// ports of each other, so the *decision* lives here and each side only
// supplies its own pointer reader).
//
// Spec pointer/set (and pointer/interpolate) `in` activation: "If the
// effective JSON Pointer cannot be resolved against the glTF asset, if the
// Object Model type of the resolved property does not match the type T, or if
// the property is not mutable, activate the `err` output flow".
// Environment-neutral (no node/DOM imports).
import { core21PointerInfo, type Core21PointerInfo } from "./object-model-21.js";
import { memoizeByString, pointerTokens } from "./pointer-memo.js";
import { isExtrasPointer, resolveObjectModelEntry } from "./object-model-table.js";
import type { ObjectModelRegistry, OmEntry } from "./object-model-table.js";

// Properties no graph may write: every KHR_interactivity virtual pointer
// (asset capabilities, limits, activeCamera, animation state, delay/event
// references -- all declared read-only by the spec's "Extending glTF Object
// Model" section), array `.length` pseudo-properties, and a node's derived
// `globalMatrix`.
export function isReadOnlyPointer(resolved: string): boolean {
  return isReadOnlyMemo(resolved);
}

// Pure function of the pointer text (memoized, pointer-memo.ts).
const isReadOnlyMemo = memoizeByString((resolved: string): boolean => {
  if (resolved.includes("/extensions/KHR_interactivity/")) {
    return true;
  }
  if (core21PointerInfo(resolved)?.readOnly) {
    return true;
  }
  const tokens = pointerTokens(resolved);
  const last = tokens[tokens.length - 1] ?? "";
  return last.endsWith(".length") || last === "globalMatrix";
});

// Whether a property currently holding `current` (as resolved from the asset)
// has an Object Model type that `signature` can write to. Scalars are
// number/boolean; vectors/quaternions/matrices are arrays of 2/3/4/9/16.
export function propertyAcceptsSignature(current: unknown, signature: string): boolean {
  if (typeof current === "boolean") {
    return signature === "bool";
  }
  if (typeof current === "number") {
    return signature === "int" || signature === "float";
  }
  if (Array.isArray(current)) {
    switch (current.length) {
      case 2:
        return signature === "float2";
      case 3:
        return signature === "float3";
      case 4:
        return signature === "float4" || signature === "float2x2";
      case 9:
        return signature === "float3x3";
      case 16:
        return signature === "float4x4";
      default:
        return false;
    }
  }
  return false;
}

// Intermediate path elements that may legitimately be absent in the asset JSON
// (the Object Model defines defaults for them), so a write may still target a
// property below them.
const OPTIONAL_PARENT_TOKENS = new Set(["pbrMetallicRoughness", "weights", "translation", "rotation", "scale", "extras"]);

// Everything canWritePointer derives from the TEXT of the resolved pointer
// alone, computed once per distinct pointer (pointer-memo.ts). It holds no
// fact about the asset, the registry or any other mutable state: every such
// check still runs on every call below.
type WritePlan = {
  readOnly: boolean;
  core21: Readonly<Core21PointerInfo> | null;
  extras: boolean;
  // Node index of a `/nodes/N/rotation|scale` pointer, else -1.
  trsNode: number;
  // The proper prefixes `/a`, `/a/b`, ... that must exist, and whether each
  // one may legitimately be absent.
  prefixes: readonly string[];
  optional: readonly boolean[];
};

const writePlan = memoizeByString((resolved: string): WritePlan => {
  const core21 = core21PointerInfo(resolved);
  const trs = /^\/nodes\/(\d+)\/(rotation|scale)$/.exec(resolved);
  const raw = pointerTokens(resolved);
  const prefixes: string[] = [];
  const optional: boolean[] = [];
  for (let k = 1; k < raw.length; k += 1) {
    prefixes.push(`/${raw.slice(0, k).join("/")}`);
    // `extensions` and the extension objects directly below it may be absent
    // (e.g. a node without a KHR_node_visibility object still has a
    // writable `visible` property -- the Object Model defines its default).
    optional.push(OPTIONAL_PARENT_TOKENS.has(raw[k - 1]) || raw[k - 1] === "extensions" || raw[k - 2] === "extensions");
  }
  return Object.freeze({
    readOnly: isReadOnlyPointer(resolved),
    core21: core21 ? Object.freeze(core21) : null,
    extras: isExtrasPointer(resolved),
    trsNode: trs ? Number(trs[1]) : -1,
    prefixes: Object.freeze(prefixes),
    optional: Object.freeze(optional)
  });
});

// Full pre-write validation of a resolved pointer for pointer/set. `resolve`
// is the caller's own pointer reader.
//
// Only the string analysis is taken from the memoized WritePlan. The checks
// against the asset (`resolve`, index ranges, static matrix, current value
// type) and against the Object Model registry run on every call, in the same
// order as before, so the verdict always reflects the document and registry
// as they are NOW.
export function canWritePointer(
  resolved: string,
  signature: string,
  resolve: (pointer: string) => { value: unknown; isValid: boolean },
  gltf?: unknown,
  registry?: ObjectModelRegistry
): boolean {
  const plan = writePlan(resolved);
  if (plan.readOnly) {
    return false;
  }
  // glTF 2.1 core pointers (object-model-21.ts): strict declared type; the
  // resolver already reports isValid=false for gated (minVersion < 2.1) or
  // missing targets.
  const core21 = plan.core21;
  if (core21) {
    return resolve(resolved).isValid && core21.type === signature;
  }
  // Object Model table (object-model-table.ts): the pointer must match a
  // template, address existing array elements, be mutable and have exactly
  // the configured type. Pointers into `extras` are left to the generic walk.
  if (gltf !== undefined && !plan.extras) {
    const entry = resolveObjectModelEntry(gltf, resolved, registry);
    if (!entry || entry.access !== "rw" || entry.type !== signature) {
      return false;
    }
  }
  // ObjectModel.adoc: when the node carries a static `matrix`, its rotation and
  // scale pointers are undefined (translation stays defined and writable).
  if (plan.trsNode >= 0 && gltf !== undefined) {
    const matrix = (gltf as { nodes?: Array<{ matrix?: unknown }> }).nodes?.[plan.trsNode]?.matrix;
    if (Array.isArray(matrix) && matrix.length === 16) {
      return false;
    }
  }
  // Every collection element / container above the target must exist
  // (writing into a missing node, mesh, light, ... is an error, never an
  // implicit creation).
  for (let k = 0; k < plan.prefixes.length; k += 1) {
    if (!resolve(plan.prefixes[k]).isValid && !plan.optional[k]) {
      return false;
    }
  }
  const current = resolve(resolved);
  if (current.isValid && !propertyAcceptsSignature(current.value, signature)) {
    return false;
  }
  return true;
}

// pointer/get gate (Specification.adoc pointer/get step 4): the table entry
// the resolved pointer maps to, or null when the pointer cannot be resolved
// (no template, index out of range) or the Object Model type differs from
// the configured `signature`. Pointers into `extras` return "extras" so the
// caller falls back to its generic walk.
export function gateObjectModelGet(gltf: unknown, resolved: string, signature: string, registry?: ObjectModelRegistry): OmEntry | "extras" | null {
  if (isExtrasPointer(resolved)) {
    return "extras";
  }
  const entry = resolveObjectModelEntry(gltf, resolved, registry);
  // Compatibility shim: the pinned Khronos corpus (CoreReadOnlyPointers_
  // GetTests) still reads `/scene` as `int` (the scene index) although
  // ObjectModel.adoc types it `ref`; keep that read valid, writes stay `ref`.
  if (entry && entry.shape === "/scene" && signature === "int") {
    return entry;
  }
  return entry && entry.type === signature ? entry : null;
}
