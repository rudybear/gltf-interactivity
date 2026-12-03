// glTF 2.0 Asset Object Model pointer table (ObjectModel.adoc "Core Pointers"
// plus the Object Model additions of KHR_lights_punctual,
// KHR_texture_transform, KHR_materials_*, KHR_node_visibility /
// selectability / hoverability) and the three rules every runtime applies on
// top of the generic JSON walk:
//
//   1. A resolved pointer must match a template of the table. Pointers that
//      match none are "unresolvable" (pointer/get -> isValid false,
//      pointer/set -> err), except pointers under an `extras` object, which
//      the specification leaves to the implementation.
//   2. Every array index of the pointer must be inside the actual array
//      (ObjectModel.adoc basics rule 7: unresolvable pointers are undefined).
//   3. The Object Model type of the matched template must equal the node's
//      configured type (Specification.adoc pointer/get step 4, pointer/set
//      step 4) and a pointer/set target must not be read-only.
//
// The table is data: scripts/gen-om-table.mjs copies it into the Lua / Python
// / C# / GDScript runtimes (between BEGIN/END GENERATED markers) and
// `--check` fails when they drift. Keep this file environment-neutral.

export type OmType = "bool" | "int" | "float" | "float2" | "float3" | "float4" | "float4x4" | "float[]" | "ref";
export type OmAccess = "rw" | "ro";
export type OmEntry = { shape: string; type: OmType; access: OmAccess };

// Shapes use `#` for every `{}` / `[]` template segment.
const TEXTURE_SLOTS: string[] = [
  "/materials/#/emissiveTexture",
  "/materials/#/normalTexture",
  "/materials/#/occlusionTexture",
  "/materials/#/pbrMetallicRoughness/baseColorTexture",
  "/materials/#/pbrMetallicRoughness/metallicRoughnessTexture",
  "/materials/#/extensions/KHR_materials_anisotropy/anisotropyTexture",
  "/materials/#/extensions/KHR_materials_clearcoat/clearcoatNormalTexture",
  "/materials/#/extensions/KHR_materials_clearcoat/clearcoatRoughnessTexture",
  "/materials/#/extensions/KHR_materials_clearcoat/clearcoatTexture",
  "/materials/#/extensions/KHR_materials_iridescence/iridescenceTexture",
  "/materials/#/extensions/KHR_materials_iridescence/iridescenceThicknessTexture",
  "/materials/#/extensions/KHR_materials_sheen/sheenColorTexture",
  "/materials/#/extensions/KHR_materials_sheen/sheenRoughnessTexture",
  "/materials/#/extensions/KHR_materials_specular/specularColorTexture",
  "/materials/#/extensions/KHR_materials_specular/specularTexture",
  "/materials/#/extensions/KHR_materials_transmission/transmissionTexture",
  "/materials/#/extensions/KHR_materials_volume/thicknessTexture"
];

const RW: Array<[string, OmType]> = [
  ["/cameras/#/orthographic/xmag", "float"],
  ["/cameras/#/orthographic/ymag", "float"],
  ["/cameras/#/orthographic/zfar", "float"],
  ["/cameras/#/orthographic/znear", "float"],
  ["/cameras/#/perspective/aspectRatio", "float"],
  ["/cameras/#/perspective/yfov", "float"],
  ["/cameras/#/perspective/zfar", "float"],
  ["/cameras/#/perspective/znear", "float"],
  ["/extensions/KHR_lights_punctual/lights/#/color", "float3"],
  ["/extensions/KHR_lights_punctual/lights/#/intensity", "float"],
  ["/extensions/KHR_lights_punctual/lights/#/range", "float"],
  ["/extensions/KHR_lights_punctual/lights/#/spot/innerConeAngle", "float"],
  ["/extensions/KHR_lights_punctual/lights/#/spot/outerConeAngle", "float"],
  ["/materials/#/alphaCutoff", "float"],
  ["/materials/#/emissiveFactor", "float3"],
  ["/materials/#/normalTexture/scale", "float"],
  ["/materials/#/occlusionTexture/strength", "float"],
  ["/materials/#/pbrMetallicRoughness/baseColorFactor", "float4"],
  ["/materials/#/pbrMetallicRoughness/metallicFactor", "float"],
  ["/materials/#/pbrMetallicRoughness/roughnessFactor", "float"],
  ["/materials/#/extensions/KHR_materials_anisotropy/anisotropyRotation", "float"],
  ["/materials/#/extensions/KHR_materials_anisotropy/anisotropyStrength", "float"],
  ["/materials/#/extensions/KHR_materials_clearcoat/clearcoatFactor", "float"],
  ["/materials/#/extensions/KHR_materials_clearcoat/clearcoatNormalTexture/scale", "float"],
  ["/materials/#/extensions/KHR_materials_clearcoat/clearcoatRoughnessFactor", "float"],
  ["/materials/#/extensions/KHR_materials_dispersion/dispersion", "float"],
  ["/materials/#/extensions/KHR_materials_emissive_strength/emissiveStrength", "float"],
  ["/materials/#/extensions/KHR_materials_ior/ior", "float"],
  ["/materials/#/extensions/KHR_materials_iridescence/iridescenceFactor", "float"],
  ["/materials/#/extensions/KHR_materials_iridescence/iridescenceIor", "float"],
  ["/materials/#/extensions/KHR_materials_iridescence/iridescenceThicknessMaximum", "float"],
  ["/materials/#/extensions/KHR_materials_iridescence/iridescenceThicknessMinimum", "float"],
  ["/materials/#/extensions/KHR_materials_sheen/sheenColorFactor", "float3"],
  ["/materials/#/extensions/KHR_materials_sheen/sheenRoughnessFactor", "float"],
  ["/materials/#/extensions/KHR_materials_specular/specularColorFactor", "float3"],
  ["/materials/#/extensions/KHR_materials_specular/specularFactor", "float"],
  ["/materials/#/extensions/KHR_materials_transmission/transmissionFactor", "float"],
  ["/materials/#/extensions/KHR_materials_volume/attenuationColor", "float3"],
  ["/materials/#/extensions/KHR_materials_volume/attenuationDistance", "float"],
  ["/materials/#/extensions/KHR_materials_volume/thicknessFactor", "float"],
  ["/nodes/#/extensions/KHR_node_hoverability/hoverable", "bool"],
  ["/nodes/#/extensions/KHR_node_selectability/selectable", "bool"],
  ["/nodes/#/extensions/KHR_node_visibility/visible", "bool"],
  ["/nodes/#/rotation", "float4"],
  ["/nodes/#/scale", "float3"],
  ["/nodes/#/translation", "float3"],
  // float[] is not a type this extension supports: never readable/writable.
  ["/nodes/#/weights", "float[]"],
  ["/nodes/#/weights/#", "float"]
];

const RO: Array<[string, OmType]> = [
  ["/animations.length", "int"],
  ["/animations/#", "ref"],
  ["/cameras.length", "int"],
  ["/cameras/#", "ref"],
  ["/extensions/KHR_lights_punctual/lights.length", "int"],
  ["/extensions/KHR_lights_punctual/lights/#", "ref"],
  ["/materials.length", "int"],
  ["/materials/#", "ref"],
  ["/materials/#/doubleSided", "bool"],
  ["/meshes.length", "int"],
  ["/meshes/#", "ref"],
  ["/meshes/#/primitives.length", "int"],
  ["/meshes/#/primitives/#", "ref"],
  ["/meshes/#/primitives/#/material", "ref"],
  ["/nodes.length", "int"],
  ["/nodes/#", "ref"],
  ["/nodes/#/camera", "ref"],
  ["/nodes/#/children.length", "int"],
  ["/nodes/#/children/#", "ref"],
  ["/nodes/#/extensions/KHR_lights_punctual/light", "ref"],
  ["/nodes/#/globalMatrix", "float4x4"],
  ["/nodes/#/matrix", "float4x4"],
  ["/nodes/#/mesh", "ref"],
  ["/nodes/#/parent", "ref"],
  ["/nodes/#/skin", "ref"],
  ["/nodes/#/weights.length", "int"],
  ["/scene", "ref"],
  ["/scenes.length", "int"],
  ["/scenes/#", "ref"],
  ["/scenes/#/nodes.length", "int"],
  ["/scenes/#/nodes/#", "ref"],
  ["/skins.length", "int"],
  ["/skins/#", "ref"],
  ["/skins/#/joints.length", "int"],
  ["/skins/#/joints/#", "ref"],
  ["/skins/#/skeleton", "ref"]
];

function buildTable(): OmEntry[] {
  const out: OmEntry[] = [];
  for (const slot of TEXTURE_SLOTS) {
    out.push({ shape: `${slot}/extensions/KHR_texture_transform/offset`, type: "float2", access: "rw" });
    out.push({ shape: `${slot}/extensions/KHR_texture_transform/rotation`, type: "float", access: "rw" });
    out.push({ shape: `${slot}/extensions/KHR_texture_transform/scale`, type: "float2", access: "rw" });
  }
  for (const [shape, type] of RW) {
    out.push({ shape, type, access: "rw" });
  }
  for (const [shape, type] of RO) {
    out.push({ shape, type, access: "ro" });
  }
  return out.sort((a, b) => (a.shape < b.shape ? -1 : a.shape > b.shape ? 1 : 0));
}

// Sorted by shape; consumed by scripts/gen-om-table.mjs.
export const OBJECT_MODEL_TABLE: readonly OmEntry[] = buildTable();

const BY_SHAPE = new Map<string, OmEntry>(OBJECT_MODEL_TABLE.map((entry) => [entry.shape, entry]));

function splitPointer(resolved: string): string[] {
  return resolved.split("/").filter(Boolean).map((t) => t.replace(/~1/g, "/").replace(/~0/g, "~"));
}

const INDEX_TOKEN = /^\d+$/;

// Replaces every all-digit segment with `#`.
export function omShape(resolved: string): string {
  return "/" + splitPointer(resolved).map((t) => (INDEX_TOKEN.test(t) ? "#" : t)).join("/");
}

// True for pointers into application-defined `extras` objects, which this
// table does not constrain.
export function isExtrasPointer(resolved: string): boolean {
  return splitPointer(resolved).includes("extras");
}

// Looks a resolved pointer up in the table by shape; null when no Object
// Model template matches.
export function lookupObjectModelPointer(resolved: string): OmEntry | null {
  return BY_SHAPE.get(omShape(resolved)) ?? null;
}

// Rule 2: every index token addresses an element that exists. `weights/N` is
// bounded by the instantiated mesh's morph targets, which the callers'
// weights resolvers check; `.length` pseudo-properties are always defined.
export function omIndicesInRange(gltf: any, resolved: string): boolean {
  const tokens = splitPointer(resolved);
  let cur: any = gltf;
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token.endsWith(".length")) {
      return true;
    }
    if (INDEX_TOKEN.test(token)) {
      if (tokens[i - 1] === "weights") {
        return true;
      }
      const index = Number(token);
      if (!Array.isArray(cur) || index >= cur.length) {
        return false;
      }
      cur = cur[index];
    } else {
      cur = cur === undefined || cur === null ? undefined : cur[token];
    }
  }
  return true;
}

const LIGHTS = "/extensions/KHR_lights_punctual/lights";
// Property name -> collection a stored index refers to.
const REF_TARGETS: Record<string, string> = {
  camera: "/cameras",
  mesh: "/meshes",
  skin: "/skins",
  material: "/materials",
  skeleton: "/nodes",
  light: LIGHTS,
  scene: "/scenes"
};
const REF_ARRAYS: Record<string, string> = { children: "/nodes", nodes: "/nodes", joints: "/nodes" };

function collectionLength(gltf: any, collection: string): number {
  let cur: any = gltf;
  for (const token of collection.split("/").filter(Boolean)) {
    cur = cur?.[token];
  }
  return Array.isArray(cur) ? cur.length : 0;
}

// Value of a `ref`-typed template: "/collection/index" strings (the same
// representation every runtime uses). Collection elements reference
// themselves; index-valued properties reference the element they name;
// undefined properties (a node without a mesh, a root node's parent, ...)
// are invalid. Callers must have checked omIndicesInRange first.
export function resolveOmRef(gltf: any, resolved: string): { value: string; isValid: boolean } {
  const tokens = splitPointer(resolved);
  const last = tokens[tokens.length - 1];
  const invalid = { value: "", isValid: false };
  if (INDEX_TOKEN.test(last)) {
    const parentName = tokens[tokens.length - 2];
    const target = REF_ARRAYS[parentName];
    // `/nodes/{}/children/[]`-style element of a reference array.
    if (target !== undefined && tokens.length > 2 && !(tokens.length === 2)) {
      let cur: any = gltf;
      for (const token of tokens) {
        cur = cur?.[token];
      }
      if (typeof cur !== "number" || cur >= collectionLength(gltf, target)) {
        return invalid;
      }
      return { value: `${target}/${cur}`, isValid: true };
    }
    return { value: `/${tokens.join("/")}`, isValid: true };
  }
  if (last === "parent") {
    const nodeIndex = Number(tokens[1]);
    const nodes: any[] = Array.isArray(gltf?.nodes) ? gltf.nodes : [];
    for (let i = 0; i < nodes.length; i += 1) {
      if (Array.isArray(nodes[i]?.children) && nodes[i].children.includes(nodeIndex)) {
        return { value: `/nodes/${i}`, isValid: true };
      }
    }
    return invalid;
  }
  const target = REF_TARGETS[last];
  if (target === undefined) {
    return invalid;
  }
  let cur: any = gltf;
  for (const token of tokens) {
    cur = cur?.[token];
  }
  if (typeof cur !== "number" || cur < 0 || cur >= collectionLength(gltf, target)) {
    return invalid;
  }
  return { value: `${target}/${cur}`, isValid: true };
}

// Type-agnostic structural gate shared by pointer/get and pointer/set.
// Returns the matched table entry, or null when the pointer is unresolvable
// (no template, or an index outside its array).
export function resolveObjectModelEntry(gltf: any, resolved: string): OmEntry | null {
  if (isExtrasPointer(resolved)) {
    return null;
  }
  const entry = lookupObjectModelPointer(resolved);
  if (!entry || !omIndicesInRange(gltf, resolved)) {
    return null;
  }
  return entry;
}
