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

import { decodedPointerTokens, memoizeByString } from "./pointer-memo.js";

export type OmType = "bool" | "int" | "float" | "float2" | "float3" | "float4" | "float4x4" | "float[]" | "ref";
export type OmAccess = "rw" | "ro";
// `extension` is set on rows registered through ObjectModelRegistry (draft /
// vendor extensions); built-in rows leave it undefined.
export type OmEntry = { shape: string; type: OmType; access: OmAccess; extension?: string };
// A host-supplied extension Object Model row: same facts as a built-in row
// (template, type, read/write) plus the owning extension name. `template`
// uses the specification's `{}` / `[]` placeholders for array indices, e.g.
// "/extensions/KHR_audio_emitter/sources/{}/gain". `extension` may be omitted
// when the registration supplies it (`{ extension }`).
export type OmExtensionRow = { template: string; type: OmType; access: OmAccess; extension?: string };

// Shapes use `#` for every `{}` / `[]` template segment.
// ObjectModel.adoc applies KHR_texture_transform to every textureInfo (l.295); the diffuse_transmission and retroreflection
// textureInfos are declared by their extension READMEs only, their factors are not Object Model pointers.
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
  "/materials/#/extensions/KHR_materials_diffuse_transmission/diffuseTransmissionColorTexture",
  "/materials/#/extensions/KHR_materials_diffuse_transmission/diffuseTransmissionTexture",
  "/materials/#/extensions/KHR_materials_iridescence/iridescenceTexture",
  "/materials/#/extensions/KHR_materials_iridescence/iridescenceThicknessTexture",
  "/materials/#/extensions/KHR_materials_retroreflection/retroreflectionTexture",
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

// Decoded tokens of a resolved pointer. Pure function of the text: memoized,
// frozen and shared (pointer-memo.ts) -- read only.
function splitPointer(resolved: string): readonly string[] {
  return decodedPointerTokens(resolved);
}

const INDEX_TOKEN = /^\d+$/;

// Replaces every all-digit segment with `#`. Pure function of the text
// (memoized, pointer-memo.ts).
const omShapeMemo = memoizeByString((resolved: string): string => "/" + splitPointer(resolved).map((t) => (INDEX_TOKEN.test(t) ? "#" : t)).join("/"));

export function omShape(resolved: string): string {
  return omShapeMemo(resolved);
}

// True for pointers into application-defined `extras` objects, which this
// table does not constrain. Pure function of the text (memoized).
const isExtrasMemo = memoizeByString((resolved: string): boolean => splitPointer(resolved).includes("extras"));

export function isExtrasPointer(resolved: string): boolean {
  return isExtrasMemo(resolved);
}

const OM_TYPES = new Set<string>(["bool", "int", "float", "float2", "float3", "float4", "float4x4", "ref"]);
const SEGMENT_PLACEHOLDER = /^(\{[^{}/]*\}|\[[^\[\]/]*\])$/;

// Converts a row template ("/a/{}/b/[]/c") to the table's shape form
// ("/a/#/b/#/c"). Throws on a malformed template.
export function omTemplateToShape(template: string): string {
  if (typeof template !== "string" || !template.startsWith("/") || template.length < 2) {
    throw new Error(`Object Model template must be a JSON-pointer-like string starting with "/": ${JSON.stringify(template)}`);
  }
  const segments = template.slice(1).split("/");
  return "/" + segments.map((seg) => {
    if (seg === "") {
      throw new Error(`Object Model template has an empty segment: ${template}`);
    }
    return SEGMENT_PLACEHOLDER.test(seg) ? "#" : seg;
  }).join("/");
}

// Instance-scoped set of extension Object Model templates, consulted AFTER
// the built-in table. Ratified KHR extensions belong in the built-in table
// (object-model-table.ts); draft or vendor extensions are registered by the
// host, per runtime/validator instance (pass `objectModelExtensions: rows`
// to createRuntime / InteractivityRuntime / the engine factory / the
// verifier) or, for process-wide use, through the default registry
// (registerObjectModelTemplates).
//
// Registered rows resolve, type-check and enforce read-only exactly like
// built-in ones; anything unregistered stays invalid. A template may not
// shadow a built-in row or another extension's row, must live under
// `/extensions/<extension>/` (anywhere in the path) and may not belong to
// KHR_interactivity (virtual pointers are the runtime's own).
export class ObjectModelRegistry {
  private readonly byShape = new Map<string, OmEntry>();

  constructor(rows?: readonly OmExtensionRow[]) {
    if (rows) {
      this.register(rows);
    }
  }

  // Adds rows. `options.extension` is the default owner of rows that omit
  // `extension`. Atomic: nothing is added when any row is invalid. Returns
  // a function that removes exactly these rows again.
  register(rows: readonly OmExtensionRow[], options: { extension?: string } = {}): () => void {
    const staged: OmEntry[] = [];
    for (const row of rows) {
      const extension = row.extension ?? options.extension;
      if (typeof extension !== "string" || extension === "") {
        throw new Error(`Object Model row ${JSON.stringify(row.template)} has no extension name`);
      }
      if (extension === "KHR_interactivity") {
        throw new Error("KHR_interactivity pointers are runtime-defined and cannot be registered");
      }
      if (!OM_TYPES.has(row.type)) {
        throw new Error(`Object Model row ${row.template}: unsupported type ${JSON.stringify(row.type)}`);
      }
      if (row.access !== "rw" && row.access !== "ro") {
        throw new Error(`Object Model row ${row.template}: access must be "rw" or "ro"`);
      }
      const shape = omTemplateToShape(row.template);
      if (!shape.includes(`/extensions/${extension}/`)) {
        throw new Error(`Object Model row ${row.template} must sit under /extensions/${extension}/`);
      }
      if (BY_SHAPE.has(shape)) {
        throw new Error(`Object Model row ${row.template} shadows a built-in template`);
      }
      const existing = this.byShape.get(shape);
      if (existing && existing.extension !== extension) {
        throw new Error(`Object Model row ${row.template} is already registered by ${existing.extension}`);
      }
      staged.push({ shape, type: row.type, access: row.access, extension });
    }
    for (const entry of staged) {
      this.byShape.set(entry.shape, entry);
    }
    return () => {
      for (const entry of staged) {
        if (this.byShape.get(entry.shape) === entry) {
          this.byShape.delete(entry.shape);
        }
      }
    };
  }

  // Removes every row of `extension`; returns how many were removed.
  unregister(extension: string): number {
    let removed = 0;
    for (const [shape, entry] of [...this.byShape]) {
      if (entry.extension === extension) {
        this.byShape.delete(shape);
        removed += 1;
      }
    }
    return removed;
  }

  clear(): void {
    this.byShape.clear();
  }

  lookup(shape: string): OmEntry | undefined {
    return this.byShape.get(shape);
  }

  get size(): number {
    return this.byShape.size;
  }

  entries(): OmEntry[] {
    return [...this.byShape.values()].sort((a, b) => (a.shape < b.shape ? -1 : a.shape > b.shape ? 1 : 0));
  }
}

// What every entry point accepts as "the extension rows": a registry, a plain
// row list (compiled once per call site by toObjectModelRegistry), or
// nothing (the default registry).
export type ObjectModelExtensions = ObjectModelRegistry | readonly OmExtensionRow[];

export function createObjectModelRegistry(rows?: readonly OmExtensionRow[]): ObjectModelRegistry {
  return new ObjectModelRegistry(rows);
}

// Process-wide registry used when a runtime / validator is given no
// `objectModelExtensions`. Empty unless the host registers into it; prefer
// per-instance rows, which never touch it.
const defaultRegistry = new ObjectModelRegistry();

export function getDefaultObjectModelRegistry(): ObjectModelRegistry {
  return defaultRegistry;
}

// Registers draft / vendor extension templates into the default registry (or
// `options.registry`). Returns an unregister function.
export function registerObjectModelTemplates(
  rows: readonly OmExtensionRow[],
  options: { extension?: string; registry?: ObjectModelRegistry } = {}
): () => void {
  return (options.registry ?? defaultRegistry).register(rows, { extension: options.extension });
}

export function unregisterObjectModelTemplates(extension: string, registry: ObjectModelRegistry = defaultRegistry): number {
  return registry.unregister(extension);
}

// Normalizes the `objectModelExtensions` option: rows are compiled into a
// fresh instance registry (no global state); a registry is used as given;
// undefined / null selects the default registry.
export function toObjectModelRegistry(source: ObjectModelExtensions | null | undefined): ObjectModelRegistry {
  if (source === undefined || source === null) {
    return defaultRegistry;
  }
  return source instanceof ObjectModelRegistry ? source : new ObjectModelRegistry(source);
}

// Looks a resolved pointer up in the built-in table by shape, then in the
// extension registry; null when no Object Model template matches.
export function lookupObjectModelPointer(resolved: string, registry: ObjectModelRegistry = defaultRegistry): OmEntry | null {
  const shape = omShape(resolved);
  return BY_SHAPE.get(shape) ?? registry.lookup(shape) ?? null;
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
export function resolveObjectModelEntry(gltf: any, resolved: string, registry: ObjectModelRegistry = defaultRegistry): OmEntry | null {
  if (isExtrasPointer(resolved)) {
    return null;
  }
  const entry = lookupObjectModelPointer(resolved, registry);
  if (!entry || !omIndicesInRange(gltf, resolved)) {
    return null;
  }
  return entry;
}
