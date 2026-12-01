// Structural validation for glTF 2.1 core additions. Deliberately separate
// from the KHR_interactivity validator (packages/ir validate.ts): this checks
// only the document-level 2.1 constructs (versions, uniqueIds, external
// assets/files, shapes, bounding volumes, visibility animation, scenes,
// GLB chunk references). It is not a full glTF schema validator.

import { GLB_CHUNK_ENCODING_PLAIN, bufferChunkIndex, type Container } from "./container.js";
import { findQuantizedAttributes } from "./downlevel.js";
import { compareVersions, minVersionAtLeast, tryParseVersion } from "./version.js";

export type Gltf21Severity = "error" | "warning";

export type Gltf21Diagnostic = {
  code: string;
  severity: Gltf21Severity;
  /** JSON pointer into the glTF JSON. */
  pointer: string;
  message: string;
};

const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;

const BUILTIN_SHAPES = ["box", "capsule", "convexMesh", "cylinder", "mesh", "plane", "sphere"];
const GLTF_MIME = ["model/gltf+json", "model/gltf-binary"];
// Forbidden unique ID characters (spec "Unique IDs"), plus any control character.
const UID_FORBIDDEN = /["#*,.:|?@<>{}\[\]/\\%\u0000-\u001f\u007f-\u009f]/;

const isObj = (v: unknown): v is Record<string, any> => typeof v === "object" && v !== null && !Array.isArray(v);
const isIndex = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : []);

/** Resolve an RFC 6901 JSON pointer. Returns { found: false } when unresolvable. */
export function resolveJsonPointer(root: any, pointer: string): { found: boolean; value?: any } {
  if (pointer === "") return { found: true, value: root };
  if (!pointer.startsWith("/")) return { found: false };
  let cur = root;
  for (const raw of pointer.slice(1).split("/")) {
    if (/~(?![01])/.test(raw)) return { found: false };
    const key = raw.replace(/~1/g, "/").replace(/~0/g, "~");
    if (Array.isArray(cur)) {
      if (!/^(0|[1-9][0-9]*)$/.test(key) || Number(key) >= cur.length) return { found: false };
      cur = cur[Number(key)];
    } else if (isObj(cur) && Object.prototype.hasOwnProperty.call(cur, key)) {
      cur = cur[key];
    } else {
      return { found: false };
    }
  }
  return { found: true, value: cur };
}

export function validateGltf21(json: any, container?: Container): Gltf21Diagnostic[] {
  const out: Gltf21Diagnostic[] = [];
  const err = (code: string, pointer: string, message: string) => out.push({ code, severity: "error", pointer, message });
  const warn = (code: string, pointer: string, message: string) => out.push({ code, severity: "warning", pointer, message });

  if (!isObj(json)) {
    err("G21001", "", "glTF root must be a JSON object.");
    return out;
  }
  const active = minVersionAtLeast(json, "2.1");

  // --- Asset versions -------------------------------------------------------
  const asset = json.asset;
  if (!isObj(asset)) {
    err("G21001", "/asset", "asset is required.");
  } else {
    const v = tryParseVersion(asset.version);
    if (!v) {
      err("G21001", "/asset/version", `asset.version ${JSON.stringify(asset.version)} does not match the version grammar <major>.<minor> (no leading zeros, max 9 digits).`);
    }
    if (asset.minVersion !== undefined) {
      const m = tryParseVersion(asset.minVersion);
      if (!m) {
        err("G21002", "/asset/minVersion", `asset.minVersion ${JSON.stringify(asset.minVersion)} does not match the version grammar.`);
      } else if (v && compareVersions(m, v) > 0) {
        err("G21003", "/asset/minVersion", `asset.minVersion ${asset.minVersion} is greater than asset.version ${asset.version}.`);
      }
    }
  }

  // --- Unique IDs -------------------------------------------------------------
  if (json.uniqueIds !== undefined) {
    if (!isObj(json.uniqueIds)) {
      err("G21010", "/uniqueIds", "uniqueIds must be an object.");
    } else {
      for (const [key, entry] of Object.entries(json.uniqueIds)) {
        const base = `/uniqueIds/${escapePtr(key)}`;
        if (key === "") {
          err("G21010", base, "Unique IDs must not be empty strings.");
        } else if (UID_FORBIDDEN.test(key)) {
          err("G21010", base, `Unique ID ${JSON.stringify(key)} contains a forbidden character.`);
        }
        if (!isObj(entry) || typeof entry.pointer !== "string") {
          err("G21011", base, "Unique ID entry must be an object with a string `pointer`.");
          continue;
        }
        const p: string = entry.pointer;
        if (p === "") {
          err("G21011", `${base}/pointer`, "Unique ID pointer must not be an empty string.");
        } else if (p === "/uniqueIds" || p.startsWith("/uniqueIds/")) {
          err("G21012", `${base}/pointer`, "Unique ID pointer must not point into uniqueIds.");
        } else if (!resolveJsonPointer(json, p).found) {
          err("G21013", `${base}/pointer`, `Unique ID pointer ${JSON.stringify(p)} does not resolve to an element of the asset.`);
        }
      }
    }
  }

  // --- Files / external assets ------------------------------------------------
  const files = arr(json.files);
  const bufferViews = arr(json.bufferViews);
  files.forEach((file, i) => {
    const base = `/files/${i}`;
    if (!isObj(file)) {
      err("G21030", base, "file must be an object.");
      return;
    }
    if (typeof file.mimeType !== "string" || file.mimeType === "") {
      err("G21031", `${base}/mimeType`, "file.mimeType is required.");
    }
    const hasUri = file.uri !== undefined;
    const hasBv = file.bufferView !== undefined;
    if (hasUri === hasBv) {
      err("G21032", base, hasUri ? "file must define exactly one of uri or bufferView, not both." : "file must define exactly one of uri or bufferView.");
    }
    if (hasBv && (!isIndex(file.bufferView) || file.bufferView >= bufferViews.length)) {
      err("G21033", `${base}/bufferView`, "file.bufferView does not reference an existing bufferView.");
    } else if (hasBv && container?.kind === "glb") {
      const bv = bufferViews[file.bufferView];
      const ci = isObj(bv) && isIndex(bv.buffer) ? bufferChunkIndex(json, bv.buffer) : undefined;
      if (ci !== undefined && ci === container.jsonChunkIndex) {
        err("G21034", `${base}/bufferView`, "file data must not come from the main (first) JSON chunk.");
      }
    }
    if (file.aliases !== undefined) {
      if (!GLTF_MIME.includes(file.mimeType)) {
        warn("G21035", `${base}/aliases`, "aliases are only defined for model/gltf+json and model/gltf-binary files; ignored unless an extension allows them.");
      }
      arr(file.aliases).forEach((a, ai) => {
        if (!isObj(a) || typeof a.alias !== "string" || !isIndex(a.file) || a.file >= files.length) {
          err("G21036", `${base}/aliases/${ai}`, "alias requires a string `alias` and a `file` index into files.");
        }
      });
    }
  });

  const externalAssets = arr(json.externalAssets);
  externalAssets.forEach((ea, i) => {
    const base = `/externalAssets/${i}`;
    if (!isObj(ea) || !isIndex(ea.file) || ea.file >= files.length) {
      err("G21037", `${base}/file`, "externalAsset.file must reference an existing file.");
      return;
    }
    const f = files[ea.file];
    if (isObj(f) && !GLTF_MIME.includes(f.mimeType)) {
      err("G21038", `${base}/file`, `externalAsset file must have mimeType model/gltf+json or model/gltf-binary (got ${JSON.stringify(f.mimeType)}).`);
    }
  });

  const meshes = arr(json.meshes);
  arr(json.nodes).forEach((node, i) => {
    if (!isObj(node)) return;
    const base = `/nodes/${i}`;
    if (node.externalAsset !== undefined) {
      if (!isIndex(node.externalAsset) || node.externalAsset >= externalAssets.length) {
        err("G21039", `${base}/externalAsset`, "node.externalAsset does not reference an existing externalAssets entry.");
      }
      if (node.mesh !== undefined) {
        err("G21040", base, "A node must not define both externalAsset and mesh.");
      }
    }
    if (node.visible !== undefined) {
      if (typeof node.visible !== "boolean") {
        err("G21041", `${base}/visible`, "node.visible must be a boolean.");
      }
      if (!active) {
        warn("G21090", `${base}/visible`, "node.visible is ignored unless asset.minVersion >= 2.1 (forward-compat rules).");
      }
    }
    if (node.boundingVolume !== undefined) {
      const bv = node.boundingVolume;
      const bp = `${base}/boundingVolume`;
      const shapes = arr(json.shapes);
      if (!isObj(bv) || !isIndex(bv.shape) || bv.shape >= shapes.length) {
        err("G21050", `${bp}/shape`, "boundingVolume.shape must reference an existing shape.");
      } else {
        const type = isObj(shapes[bv.shape]) ? shapes[bv.shape].type : undefined;
        if (type !== "box" && type !== "sphere") {
          err("G21051", `${bp}/shape`, `Bounding volume shapes must be of type box or sphere (got ${JSON.stringify(type)}).`);
        }
      }
    }
  });

  // --- Shapes -------------------------------------------------------------------
  arr(json.shapes).forEach((shape, i) => validateShape(shape, i, json, meshes, err));

  // --- Animations ---------------------------------------------------------------
  arr(json.animations).forEach((anim, ai) => {
    arr(anim?.channels).forEach((ch, ci) => {
      if (ch?.target?.path !== "visible") return;
      const base = `/animations/${ai}/channels/${ci}`;
      if (!active) {
        warn("G21091", `${base}/target/path`, "animation target `visible` requires asset.minVersion >= 2.1.");
      }
      const sampler = isIndex(ch.sampler) ? arr(anim.samplers)[ch.sampler] : undefined;
      if (isObj(sampler) && sampler.interpolation !== "STEP") {
        err("G21060", `/animations/${ai}/samplers/${ch.sampler}/interpolation`, "Samplers animating `visible` must use STEP interpolation.");
      }
    });
  });

  // --- Scenes --------------------------------------------------------------------
  if (arr(json.scenes).length > 1) {
    warn("G21070", "/scenes", "Multiple scenes are deprecated in glTF 2.1; assets SHOULD contain at most one scene.");
  }
  if (typeof json.scene === "number" && json.scene !== 0) {
    warn("G21071", "/scene", "A default scene index other than 0 is deprecated in glTF 2.1.");
  }

  // --- Version-gated features used without minVersion -----------------------------
  if (!active) {
    arr(json.materials).forEach((m, i) => {
      if (isObj(m) && m.emissiveStrength !== undefined) {
        warn("G21092", `/materials/${i}/emissiveStrength`, "emissiveStrength is ignored unless asset.minVersion >= 2.1 (use KHR_materials_emissive_strength instead).");
      }
    });
    arr(json.images).forEach((im, i) => {
      if (isObj(im) && im.mimeType === "image/webp" && !usesWebpExtension(json, i)) {
        warn("G21093", `/images/${i}/mimeType`, "WebP images require asset.minVersion >= 2.1 or EXT_texture_webp.");
      }
    });
    if (!arr(json.extensionsUsed).includes("KHR_mesh_quantization")) {
      const q = findQuantizedAttributes(json);
      if (q.length > 0) {
        warn("G21094", q[0].pointer, "Quantized attribute types require asset.minVersion >= 2.1 or KHR_mesh_quantization.");
      }
    }
  }

  // --- Buffers / GLB chunks --------------------------------------------------------
  arr(json.buffers).forEach((buffer, i) => {
    if (!isObj(buffer)) return;
    const base = `/buffers/${i}`;
    if (buffer.chunk !== undefined && !isIndex(buffer.chunk)) {
      err("G21080", `${base}/chunk`, "buffer.chunk must be a non-negative integer.");
      return;
    }
    if (buffer.chunk !== undefined && buffer.uri !== undefined) {
      err("G21081", base, "buffer must not define both chunk and uri.");
    }
    if (i > 0 && buffer.chunk === undefined && buffer.uri === undefined) {
      err("G21082", base, "Only buffer 0 may omit both chunk and uri; this buffer has no explicit data source.");
    }
    if (!container) return;
    if (buffer.chunk !== undefined && container.kind !== "glb") {
      err("G21083", `${base}/chunk`, "buffer.chunk requires a GLB container.");
      return;
    }
    if (container.kind !== "glb") return;
    const ci = bufferChunkIndex(json, i);
    if (ci === undefined) return;
    const chunk = container.chunks[ci];
    const ptr = buffer.chunk !== undefined ? `${base}/chunk` : base;
    if (!chunk) {
      err("G21084", ptr, `buffer references chunk ${ci}, which is not present in the GLB (${container.chunks.length} chunks).`);
      return;
    }
    if (buffer.chunk === undefined && chunk.type !== CHUNK_BIN) {
      err("G21084", ptr, "buffer 0 implicitly references chunk 1, which must be a BIN chunk.");
    }
    if ((chunk.encoding ?? GLB_CHUNK_ENCODING_PLAIN) !== GLB_CHUNK_ENCODING_PLAIN) {
      err("G21085", ptr, `chunk ${ci} has unknown chunk encoding 0x${(chunk.encoding ?? 0).toString(16)}; implementations MUST refuse to load it.`);
    } else if (typeof buffer.byteLength === "number" && buffer.byteLength > chunk.bytes.length) {
      err("G21086", `${base}/byteLength`, `buffer.byteLength (${buffer.byteLength}) exceeds chunk ${ci} length (${chunk.bytes.length}).`);
    }
    if (container.glbVersion !== 3 && ci !== 1) {
      err("G21087", ptr, "GLBv2 containers have at most a JSON and one BIN chunk; only chunk 1 can be referenced.");
    }
    if (chunk.type === CHUNK_JSON && ci === container.jsonChunkIndex) {
      warn("G21088", ptr, "buffer references the main JSON chunk.");
    }
  });

  return out;
}

function usesWebpExtension(json: any, imageIndex: number): boolean {
  return arr(json.textures).some((t) => t?.extensions?.EXT_texture_webp?.source === imageIndex);
}

function escapePtr(key: string): string {
  return key.replace(/~/g, "~0").replace(/\//g, "~1");
}

function validateShape(
  shape: any,
  i: number,
  json: any,
  meshes: any[],
  err: (code: string, pointer: string, message: string) => void
): void {
  const base = `/shapes/${i}`;
  if (!isObj(shape) || typeof shape.type !== "string") {
    err("G21042", `${base}/type`, "shape.type is required.");
    return;
  }
  const type: string = shape.type;
  if (BUILTIN_SHAPES.includes(type)) {
    for (const other of BUILTIN_SHAPES) {
      if (other !== type && shape[other] !== undefined) {
        err("G21043", `${base}/${other}`, `A shape of type ${type} must not define a ${other} sub-object.`);
      }
    }
  }
  const sub = shape[type];
  if ((type === "mesh" || type === "convexMesh") && !isObj(sub)) {
    err("G21044", `${base}/${type}`, `A ${type} shape requires a ${type} sub-object.`);
  }
  if (sub !== undefined && !isObj(sub)) {
    err("G21044", `${base}/${type}`, `${type} must be an object.`);
    return;
  }
  const s = isObj(sub) ? sub : {};
  const positive = (key: string, v: unknown, def?: number) => {
    const val = v === undefined ? def : v;
    if (val !== undefined && !(typeof val === "number" && val > 0)) {
      err("G21045", `${base}/${type}/${key}`, `${type}.${key} must be a positive, non-zero number.`);
    }
  };
  const nonNegative = (key: string, v: unknown, def: number) => {
    const val = v === undefined ? def : v;
    if (!(typeof val === "number" && val >= 0)) {
      err("G21045", `${base}/${type}/${key}`, `${type}.${key} must be non-negative.`);
    }
  };
  switch (type) {
    case "sphere":
      positive("radius", s.radius, 0.5);
      break;
    case "box":
      if (s.size !== undefined && (!Array.isArray(s.size) || s.size.length !== 3 || s.size.some((c: any) => !(typeof c === "number" && c > 0)))) {
        err("G21045", `${base}/box/size`, "box.size must have three positive, non-zero components.");
      }
      break;
    case "cylinder":
    case "capsule": {
      positive("height", s.height, type === "cylinder" ? 2 : 1);
      nonNegative("radiusTop", s.radiusTop, 0.5);
      nonNegative("radiusBottom", s.radiusBottom, 0.5);
      const top = s.radiusTop ?? 0.5;
      const bottom = s.radiusBottom ?? 0.5;
      if (typeof top === "number" && typeof bottom === "number" && top === 0 && bottom === 0) {
        err("G21045", `${base}/${type}`, `${type} needs at least one non-zero radius.`);
      }
      break;
    }
    case "plane":
      positive("sizeX", s.sizeX);
      positive("sizeZ", s.sizeZ);
      break;
    case "mesh":
    case "convexMesh": {
      if (!isObj(sub)) break;
      const mi = s.mesh;
      if (!isIndex(mi) || mi >= meshes.length) {
        err("G21046", `${base}/${type}/mesh`, `${type}.mesh must reference an existing mesh.`);
        break;
      }
      const prims = arr(meshes[mi]?.primitives);
      if (prims.length !== 1) {
        err("G21047", `/meshes/${mi}/primitives`, `Meshes used by shapes must have exactly one primitive (has ${prims.length}).`);
        break;
      }
      const prim = prims[0];
      const mode = prim?.mode ?? 4;
      if (mode !== 4 && mode !== 5 && mode !== 6) {
        err("G21048", `/meshes/${mi}/primitives/0/mode`, "Mesh shape primitives must use a triangle mode (4, 5 or 6).");
      }
      if (!isObj(prim?.attributes) || prim.attributes.POSITION === undefined) {
        err("G21049", `/meshes/${mi}/primitives/0/attributes`, "Mesh shape primitives must have a POSITION attribute.");
      }
      break;
    }
  }
  void json;
}
