# JSON Pointer Template resolver for compiled rt.ptr_get/rt.ptr_set calls.
# Transcribed from packages/runtime-lib/src/pointer.ts: Object Model table
# gating (pointers must match a template of the generated table, indices in
# range, exact type; set/interpolate additionally need an rw template; `extras`
# pointers stay on the generic walk), plain property/array traversal, TRS defaults, node matrix/globalMatrix (get + set), morph-target
# weights (get + set), ref-typed sibling-collection reads, and the
# KHR_interactivity host-fed/runtime virtual pointers. 0-based throughout —
# glTF JSON documents decode to native Python dicts/lists via the stdlib
# `json` module, so there's no array-index-base conversion needed anywhere in
# this file (unlike the Lua backend's pointer.lua, which needs "+1" nearly
# everywhere it touches a decoded-JSON array).
import math
import re

from .kmath import mat4_compose, mat4_mul
from .object_model_21 import asset_capability_version, core21_pointer_info, resolve_core21_pointer

_TILDE1 = re.compile("~1")
_TILDE0 = re.compile("~0")

# Object Model pointer table (generated from packages/kernel/src/object-model-table.ts by
# scripts/gen-om-table.mjs; rows are "shape|type|access", `#` = any index segment).
# BEGIN GENERATED OM TABLE
OM_TABLE_ROWS = [
    "/animations.length|int|ro",
    "/animations/#|ref|ro",
    "/cameras.length|int|ro",
    "/cameras/#|ref|ro",
    "/cameras/#/orthographic/xmag|float|rw",
    "/cameras/#/orthographic/ymag|float|rw",
    "/cameras/#/orthographic/zfar|float|rw",
    "/cameras/#/orthographic/znear|float|rw",
    "/cameras/#/perspective/aspectRatio|float|rw",
    "/cameras/#/perspective/yfov|float|rw",
    "/cameras/#/perspective/zfar|float|rw",
    "/cameras/#/perspective/znear|float|rw",
    "/extensions/KHR_lights_punctual/lights.length|int|ro",
    "/extensions/KHR_lights_punctual/lights/#|ref|ro",
    "/extensions/KHR_lights_punctual/lights/#/color|float3|rw",
    "/extensions/KHR_lights_punctual/lights/#/intensity|float|rw",
    "/extensions/KHR_lights_punctual/lights/#/range|float|rw",
    "/extensions/KHR_lights_punctual/lights/#/spot/innerConeAngle|float|rw",
    "/extensions/KHR_lights_punctual/lights/#/spot/outerConeAngle|float|rw",
    "/materials.length|int|ro",
    "/materials/#|ref|ro",
    "/materials/#/alphaCutoff|float|rw",
    "/materials/#/doubleSided|bool|ro",
    "/materials/#/emissiveFactor|float3|rw",
    "/materials/#/emissiveTexture/extensions/KHR_texture_transform/offset|float2|rw",
    "/materials/#/emissiveTexture/extensions/KHR_texture_transform/rotation|float|rw",
    "/materials/#/emissiveTexture/extensions/KHR_texture_transform/scale|float2|rw",
    "/materials/#/extensions/KHR_materials_anisotropy/anisotropyRotation|float|rw",
    "/materials/#/extensions/KHR_materials_anisotropy/anisotropyStrength|float|rw",
    "/materials/#/extensions/KHR_materials_anisotropy/anisotropyTexture/extensions/KHR_texture_transform/offset|float2|rw",
    "/materials/#/extensions/KHR_materials_anisotropy/anisotropyTexture/extensions/KHR_texture_transform/rotation|float|rw",
    "/materials/#/extensions/KHR_materials_anisotropy/anisotropyTexture/extensions/KHR_texture_transform/scale|float2|rw",
    "/materials/#/extensions/KHR_materials_clearcoat/clearcoatFactor|float|rw",
    "/materials/#/extensions/KHR_materials_clearcoat/clearcoatNormalTexture/extensions/KHR_texture_transform/offset|float2|rw",
    "/materials/#/extensions/KHR_materials_clearcoat/clearcoatNormalTexture/extensions/KHR_texture_transform/rotation|float|rw",
    "/materials/#/extensions/KHR_materials_clearcoat/clearcoatNormalTexture/extensions/KHR_texture_transform/scale|float2|rw",
    "/materials/#/extensions/KHR_materials_clearcoat/clearcoatNormalTexture/scale|float|rw",
    "/materials/#/extensions/KHR_materials_clearcoat/clearcoatRoughnessFactor|float|rw",
    "/materials/#/extensions/KHR_materials_clearcoat/clearcoatRoughnessTexture/extensions/KHR_texture_transform/offset|float2|rw",
    "/materials/#/extensions/KHR_materials_clearcoat/clearcoatRoughnessTexture/extensions/KHR_texture_transform/rotation|float|rw",
    "/materials/#/extensions/KHR_materials_clearcoat/clearcoatRoughnessTexture/extensions/KHR_texture_transform/scale|float2|rw",
    "/materials/#/extensions/KHR_materials_clearcoat/clearcoatTexture/extensions/KHR_texture_transform/offset|float2|rw",
    "/materials/#/extensions/KHR_materials_clearcoat/clearcoatTexture/extensions/KHR_texture_transform/rotation|float|rw",
    "/materials/#/extensions/KHR_materials_clearcoat/clearcoatTexture/extensions/KHR_texture_transform/scale|float2|rw",
    "/materials/#/extensions/KHR_materials_diffuse_transmission/diffuseTransmissionColorTexture/extensions/KHR_texture_transform/offset|float2|rw",
    "/materials/#/extensions/KHR_materials_diffuse_transmission/diffuseTransmissionColorTexture/extensions/KHR_texture_transform/rotation|float|rw",
    "/materials/#/extensions/KHR_materials_diffuse_transmission/diffuseTransmissionColorTexture/extensions/KHR_texture_transform/scale|float2|rw",
    "/materials/#/extensions/KHR_materials_diffuse_transmission/diffuseTransmissionTexture/extensions/KHR_texture_transform/offset|float2|rw",
    "/materials/#/extensions/KHR_materials_diffuse_transmission/diffuseTransmissionTexture/extensions/KHR_texture_transform/rotation|float|rw",
    "/materials/#/extensions/KHR_materials_diffuse_transmission/diffuseTransmissionTexture/extensions/KHR_texture_transform/scale|float2|rw",
    "/materials/#/extensions/KHR_materials_dispersion/dispersion|float|rw",
    "/materials/#/extensions/KHR_materials_emissive_strength/emissiveStrength|float|rw",
    "/materials/#/extensions/KHR_materials_ior/ior|float|rw",
    "/materials/#/extensions/KHR_materials_iridescence/iridescenceFactor|float|rw",
    "/materials/#/extensions/KHR_materials_iridescence/iridescenceIor|float|rw",
    "/materials/#/extensions/KHR_materials_iridescence/iridescenceTexture/extensions/KHR_texture_transform/offset|float2|rw",
    "/materials/#/extensions/KHR_materials_iridescence/iridescenceTexture/extensions/KHR_texture_transform/rotation|float|rw",
    "/materials/#/extensions/KHR_materials_iridescence/iridescenceTexture/extensions/KHR_texture_transform/scale|float2|rw",
    "/materials/#/extensions/KHR_materials_iridescence/iridescenceThicknessMaximum|float|rw",
    "/materials/#/extensions/KHR_materials_iridescence/iridescenceThicknessMinimum|float|rw",
    "/materials/#/extensions/KHR_materials_iridescence/iridescenceThicknessTexture/extensions/KHR_texture_transform/offset|float2|rw",
    "/materials/#/extensions/KHR_materials_iridescence/iridescenceThicknessTexture/extensions/KHR_texture_transform/rotation|float|rw",
    "/materials/#/extensions/KHR_materials_iridescence/iridescenceThicknessTexture/extensions/KHR_texture_transform/scale|float2|rw",
    "/materials/#/extensions/KHR_materials_retroreflection/retroreflectionTexture/extensions/KHR_texture_transform/offset|float2|rw",
    "/materials/#/extensions/KHR_materials_retroreflection/retroreflectionTexture/extensions/KHR_texture_transform/rotation|float|rw",
    "/materials/#/extensions/KHR_materials_retroreflection/retroreflectionTexture/extensions/KHR_texture_transform/scale|float2|rw",
    "/materials/#/extensions/KHR_materials_sheen/sheenColorFactor|float3|rw",
    "/materials/#/extensions/KHR_materials_sheen/sheenColorTexture/extensions/KHR_texture_transform/offset|float2|rw",
    "/materials/#/extensions/KHR_materials_sheen/sheenColorTexture/extensions/KHR_texture_transform/rotation|float|rw",
    "/materials/#/extensions/KHR_materials_sheen/sheenColorTexture/extensions/KHR_texture_transform/scale|float2|rw",
    "/materials/#/extensions/KHR_materials_sheen/sheenRoughnessFactor|float|rw",
    "/materials/#/extensions/KHR_materials_sheen/sheenRoughnessTexture/extensions/KHR_texture_transform/offset|float2|rw",
    "/materials/#/extensions/KHR_materials_sheen/sheenRoughnessTexture/extensions/KHR_texture_transform/rotation|float|rw",
    "/materials/#/extensions/KHR_materials_sheen/sheenRoughnessTexture/extensions/KHR_texture_transform/scale|float2|rw",
    "/materials/#/extensions/KHR_materials_specular/specularColorFactor|float3|rw",
    "/materials/#/extensions/KHR_materials_specular/specularColorTexture/extensions/KHR_texture_transform/offset|float2|rw",
    "/materials/#/extensions/KHR_materials_specular/specularColorTexture/extensions/KHR_texture_transform/rotation|float|rw",
    "/materials/#/extensions/KHR_materials_specular/specularColorTexture/extensions/KHR_texture_transform/scale|float2|rw",
    "/materials/#/extensions/KHR_materials_specular/specularFactor|float|rw",
    "/materials/#/extensions/KHR_materials_specular/specularTexture/extensions/KHR_texture_transform/offset|float2|rw",
    "/materials/#/extensions/KHR_materials_specular/specularTexture/extensions/KHR_texture_transform/rotation|float|rw",
    "/materials/#/extensions/KHR_materials_specular/specularTexture/extensions/KHR_texture_transform/scale|float2|rw",
    "/materials/#/extensions/KHR_materials_transmission/transmissionFactor|float|rw",
    "/materials/#/extensions/KHR_materials_transmission/transmissionTexture/extensions/KHR_texture_transform/offset|float2|rw",
    "/materials/#/extensions/KHR_materials_transmission/transmissionTexture/extensions/KHR_texture_transform/rotation|float|rw",
    "/materials/#/extensions/KHR_materials_transmission/transmissionTexture/extensions/KHR_texture_transform/scale|float2|rw",
    "/materials/#/extensions/KHR_materials_volume/attenuationColor|float3|rw",
    "/materials/#/extensions/KHR_materials_volume/attenuationDistance|float|rw",
    "/materials/#/extensions/KHR_materials_volume/thicknessFactor|float|rw",
    "/materials/#/extensions/KHR_materials_volume/thicknessTexture/extensions/KHR_texture_transform/offset|float2|rw",
    "/materials/#/extensions/KHR_materials_volume/thicknessTexture/extensions/KHR_texture_transform/rotation|float|rw",
    "/materials/#/extensions/KHR_materials_volume/thicknessTexture/extensions/KHR_texture_transform/scale|float2|rw",
    "/materials/#/normalTexture/extensions/KHR_texture_transform/offset|float2|rw",
    "/materials/#/normalTexture/extensions/KHR_texture_transform/rotation|float|rw",
    "/materials/#/normalTexture/extensions/KHR_texture_transform/scale|float2|rw",
    "/materials/#/normalTexture/scale|float|rw",
    "/materials/#/occlusionTexture/extensions/KHR_texture_transform/offset|float2|rw",
    "/materials/#/occlusionTexture/extensions/KHR_texture_transform/rotation|float|rw",
    "/materials/#/occlusionTexture/extensions/KHR_texture_transform/scale|float2|rw",
    "/materials/#/occlusionTexture/strength|float|rw",
    "/materials/#/pbrMetallicRoughness/baseColorFactor|float4|rw",
    "/materials/#/pbrMetallicRoughness/baseColorTexture/extensions/KHR_texture_transform/offset|float2|rw",
    "/materials/#/pbrMetallicRoughness/baseColorTexture/extensions/KHR_texture_transform/rotation|float|rw",
    "/materials/#/pbrMetallicRoughness/baseColorTexture/extensions/KHR_texture_transform/scale|float2|rw",
    "/materials/#/pbrMetallicRoughness/metallicFactor|float|rw",
    "/materials/#/pbrMetallicRoughness/metallicRoughnessTexture/extensions/KHR_texture_transform/offset|float2|rw",
    "/materials/#/pbrMetallicRoughness/metallicRoughnessTexture/extensions/KHR_texture_transform/rotation|float|rw",
    "/materials/#/pbrMetallicRoughness/metallicRoughnessTexture/extensions/KHR_texture_transform/scale|float2|rw",
    "/materials/#/pbrMetallicRoughness/roughnessFactor|float|rw",
    "/meshes.length|int|ro",
    "/meshes/#|ref|ro",
    "/meshes/#/primitives.length|int|ro",
    "/meshes/#/primitives/#|ref|ro",
    "/meshes/#/primitives/#/material|ref|ro",
    "/nodes.length|int|ro",
    "/nodes/#|ref|ro",
    "/nodes/#/camera|ref|ro",
    "/nodes/#/children.length|int|ro",
    "/nodes/#/children/#|ref|ro",
    "/nodes/#/extensions/KHR_lights_punctual/light|ref|ro",
    "/nodes/#/extensions/KHR_node_hoverability/hoverable|bool|rw",
    "/nodes/#/extensions/KHR_node_selectability/selectable|bool|rw",
    "/nodes/#/extensions/KHR_node_visibility/visible|bool|rw",
    "/nodes/#/globalMatrix|float4x4|ro",
    "/nodes/#/matrix|float4x4|ro",
    "/nodes/#/mesh|ref|ro",
    "/nodes/#/parent|ref|ro",
    "/nodes/#/rotation|float4|rw",
    "/nodes/#/scale|float3|rw",
    "/nodes/#/skin|ref|ro",
    "/nodes/#/translation|float3|rw",
    "/nodes/#/weights|float[]|rw",
    "/nodes/#/weights.length|int|ro",
    "/nodes/#/weights/#|float|rw",
    "/scene|ref|ro",
    "/scenes.length|int|ro",
    "/scenes/#|ref|ro",
    "/scenes/#/nodes.length|int|ro",
    "/scenes/#/nodes/#|ref|ro",
    "/skins.length|int|ro",
    "/skins/#|ref|ro",
    "/skins/#/joints.length|int|ro",
    "/skins/#/joints/#|ref|ro",
    "/skins/#/skeleton|ref|ro",
]
# END GENERATED OM TABLE

# --- Object Model table helpers (port of kernel object-model-table.ts) ---
_OM_BY_SHAPE = {}
for _row in OM_TABLE_ROWS:
    _shape, _ty, _acc = _row.split("|")
    _OM_BY_SHAPE[_shape] = {"shape": _shape, "type": _ty, "access": _acc}

_INDEX_TOKEN = re.compile(r"[0-9]+")


def _split_pointer(resolved: str) -> list:
    return [t.replace("~1", "/").replace("~0", "~") for t in resolved.split("/") if t]


def _is_index_token(t: str) -> bool:
    return _INDEX_TOKEN.fullmatch(t) is not None


def om_shape(resolved: str) -> str:
    return "/" + "/".join("#" if _is_index_token(t) else t for t in _split_pointer(resolved))


def is_extras_pointer(resolved: str) -> bool:
    return "extras" in _split_pointer(resolved)


_OM_TYPES = {"bool", "int", "float", "float2", "float3", "float4", "float4x4", "ref"}
_OM_PLACEHOLDER = re.compile(r"^(\{[^{}/]*\}|\[[^\[\]/]*\])$")


def om_template_to_shape(template: str) -> str:
    if not isinstance(template, str) or not template.startswith("/") or len(template) < 2:
        raise ValueError('Object Model template must start with "/": %r' % (template,))
    out = []
    for seg in template[1:].split("/"):
        if seg == "":
            raise ValueError("Object Model template has an empty segment: %s" % template)
        out.append("#" if _OM_PLACEHOLDER.match(seg) else seg)
    return "/" + "/".join(out)


# Extension Object Model templates (draft / vendor extensions): builds the
# instance-scoped shape -> entry map a host passes as `object_model_extensions`
# (a list of {"template", "type", "access", "extension"} dicts). Mirrors
# kernel ObjectModelRegistry.register: malformed rows, rows shadowing a
# built-in template, rows outside /extensions/<extension>/ and KHR_interactivity
# rows raise ValueError; nothing is registered on error.
def build_om_extensions(rows):
    out = {}
    for row in rows or []:
        ext = row.get("extension")
        if not isinstance(ext, str) or ext == "":
            raise ValueError("Object Model row %r has no extension name" % (row.get("template"),))
        if ext == "KHR_interactivity":
            raise ValueError("KHR_interactivity pointers are runtime-defined and cannot be registered")
        if row.get("type") not in _OM_TYPES:
            raise ValueError("Object Model row %s: unsupported type %r" % (row.get("template"), row.get("type")))
        if row.get("access") not in ("rw", "ro"):
            raise ValueError('Object Model row %s: access must be "rw" or "ro"' % row.get("template"))
        shape = om_template_to_shape(row.get("template"))
        if ("/extensions/%s/" % ext) not in shape:
            raise ValueError("Object Model row %s must sit under /extensions/%s/" % (row.get("template"), ext))
        if shape in _OM_BY_SHAPE:
            raise ValueError("Object Model row %s shadows a built-in template" % row.get("template"))
        if shape in out and out[shape]["extension"] != ext:
            raise ValueError("Object Model row %s is already registered by %s" % (row.get("template"), out[shape]["extension"]))
        out[shape] = {"shape": shape, "type": row["type"], "access": row["access"], "extension": ext}
    return out


def lookup_object_model_pointer(resolved: str, ext=None):
    shape = om_shape(resolved)
    entry = _OM_BY_SHAPE.get(shape)
    if entry is None and ext:
        entry = ext.get(shape)
    return entry


# One JSON step: dict key, or list element for an all-digit token; None if absent.
def _om_walk(cur, token: str):
    if isinstance(cur, dict):
        return cur.get(token)
    if isinstance(cur, list) and _is_index_token(token):
        i = int(token)
        return cur[i] if i < len(cur) else None
    return None


def om_indices_in_range(gltf, resolved: str) -> bool:
    tokens = _split_pointer(resolved)
    cur = gltf
    for i, token in enumerate(tokens):
        if token.endswith(".length"):
            return True
        if _is_index_token(token):
            if i > 0 and tokens[i - 1] == "weights":
                return True
            if not isinstance(cur, list) or int(token) >= len(cur):
                return False
            cur = cur[int(token)]
        else:
            cur = _om_walk(cur, token)
    return True


_OM_LIGHTS = "/extensions/KHR_lights_punctual/lights"
_OM_REF_TARGETS = {
    "camera": "/cameras", "mesh": "/meshes", "skin": "/skins", "material": "/materials",
    "skeleton": "/nodes", "light": _OM_LIGHTS, "scene": "/scenes",
}
_OM_REF_ARRAYS = {"children": "/nodes", "nodes": "/nodes", "joints": "/nodes"}


def _om_collection_length(gltf, collection: str) -> int:
    cur = gltf
    for token in [x for x in collection.split("/") if x]:
        cur = _om_walk(cur, token)
    return len(cur) if isinstance(cur, list) else 0


def _om_is_number(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _om_num_str(v) -> str:
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v)


def resolve_om_ref(gltf, resolved: str) -> dict:
    tokens = _split_pointer(resolved)
    last = tokens[-1] if tokens else ""
    invalid = {"value": "", "isValid": False}
    if _is_index_token(last):
        parent_name = tokens[-2] if len(tokens) >= 2 else None
        target = _OM_REF_ARRAYS.get(parent_name)
        if target is not None and len(tokens) > 2:
            cur = gltf
            for token in tokens:
                cur = _om_walk(cur, token)
            if not _om_is_number(cur) or cur >= _om_collection_length(gltf, target):
                return invalid
            return {"value": f"{target}/{_om_num_str(cur)}", "isValid": True}
        return {"value": "/" + "/".join(tokens), "isValid": True}
    if last == "parent":
        node_index = int(tokens[1]) if len(tokens) > 1 and _is_index_token(tokens[1]) else None
        nodes = gltf.get("nodes") if isinstance(gltf, dict) else None
        nodes = nodes if isinstance(nodes, list) else []
        for i, n in enumerate(nodes):
            ch = n.get("children") if isinstance(n, dict) else None
            if isinstance(ch, list) and node_index is not None and any(_om_is_number(c) and c == node_index for c in ch):
                return {"value": f"/nodes/{i}", "isValid": True}
        return invalid
    target = _OM_REF_TARGETS.get(last)
    if target is None:
        return invalid
    cur = gltf
    for token in tokens:
        cur = _om_walk(cur, token)
    if not _om_is_number(cur) or cur < 0 or cur >= _om_collection_length(gltf, target):
        return invalid
    return {"value": f"{target}/{_om_num_str(cur)}", "isValid": True}


def resolve_object_model_entry(gltf, resolved: str, ext=None):
    if is_extras_pointer(resolved):
        return None
    entry = lookup_object_model_pointer(resolved, ext)
    if entry is None or not om_indices_in_range(gltf, resolved):
        return None
    return entry


# pointer/get gate (spec step 4): table entry, "extras", or None (unresolvable
# / type mismatch). `/scene` may be read as `int` (pinned Khronos corpus shim).
def gate_object_model_get(gltf, resolved: str, signature: str, ext=None):
    if is_extras_pointer(resolved):
        return "extras"
    entry = resolve_object_model_entry(gltf, resolved, ext)
    if entry is not None and entry["shape"] == "/scene" and signature == "int":
        return entry
    return entry if entry is not None and entry["type"] == signature else None



def _decode_token(token: str) -> str:
    return token.replace("~1", "/").replace("~0", "~")


def _has_static_matrix(node) -> bool:
    return isinstance(node, dict) and isinstance(node.get("matrix"), list) and len(node["matrix"]) == 16


def _compute_local_matrix(node) -> list:
    if isinstance(node, dict) and isinstance(node.get("matrix"), list) and len(node["matrix"]) == 16:
        return [float(x) for x in node["matrix"]]
    t = [0.0, 0.0, 0.0]
    r = [0.0, 0.0, 0.0, 1.0]
    s = [1.0, 1.0, 1.0]
    if isinstance(node, dict):
        if isinstance(node.get("translation"), list):
            t = node["translation"]
        if isinstance(node.get("rotation"), list):
            r = node["rotation"]
        if isinstance(node.get("scale"), list):
            s = node["scale"]
    return mat4_compose(t, r, s)


def _find_parent(gltf, node_index: int) -> int:
    nodes = (gltf or {}).get("nodes") or []
    for i, node in enumerate(nodes):
        children = node.get("children") if isinstance(node, dict) else None
        if isinstance(children, list) and node_index in children:
            return i
    return -1


def _compute_global_matrix(gltf, node_index: int, cache: dict) -> list:
    cached = cache.get(node_index)
    if cached is not None:
        return cached
    nodes = (gltf or {}).get("nodes") or []
    local = _compute_local_matrix(nodes[node_index] if 0 <= node_index < len(nodes) else None)
    parent = _find_parent(gltf, node_index)
    global_ = mat4_mul(_compute_global_matrix(gltf, parent, cache), local) if parent >= 0 else local
    cache[node_index] = global_
    return global_


def _get_mesh_target_count(mesh) -> int:
    primitives = mesh.get("primitives") if isinstance(mesh, dict) else None
    if not isinstance(primitives, list) or len(primitives) == 0:
        return 0
    targets = primitives[0].get("targets") if isinstance(primitives[0], dict) else None
    return len(targets) if isinstance(targets, list) else 0


def _find_mesh_node_index(gltf, start_index: int):
    nodes = (gltf or {}).get("nodes")
    if not isinstance(nodes, list) or start_index < 0 or start_index >= len(nodes):
        return None
    visited = set()
    queue = [start_index]
    qi = 0
    while qi < len(queue):
        index = queue[qi]
        qi += 1
        if index is not None and index not in visited:
            visited.add(index)
            node = nodes[index] if 0 <= index < len(nodes) else None
            if isinstance(node, dict) and isinstance(node.get("mesh"), (int, float)) and not isinstance(node.get("mesh"), bool):
                return index
            children = node.get("children") if isinstance(node, dict) else None
            if isinstance(children, list):
                for c in children:
                    if isinstance(c, (int, float)) and not isinstance(c, bool):
                        queue.append(int(c))
    return None


# A pointer addressing a property whose value is an index into a sibling
# top-level collection resolves (when read with type "ref") to a reference to
# that collection element.
_REF_COLLECTIONS = {
    "mesh": "meshes", "camera": "cameras", "skin": "skins", "material": "materials",
    "scene": "scenes", "node": "nodes", "children": "nodes", "parent": "nodes",
    "nodes": "nodes", "joints": "nodes", "skeleton": "nodes", "animations": "animations",
    "meshes": "meshes", "cameras": "cameras", "skins": "skins", "materials": "materials",
    "scenes": "scenes", "lights": "lights",
}


def _resolve_pointer_ref(gltf, resolved: str) -> dict:
    tokens = [_decode_token(t) for t in resolved.split("/") if t != ""]
    if len(tokens) == 0:
        return {"value": "", "isValid": False}
    last = tokens[-1]
    is_index = last.isdigit()
    prop_token = tokens[-2] if is_index else last
    collection = _REF_COLLECTIONS.get(prop_token)
    if not collection:
        return {"value": "", "isValid": False}
    parent_tokens = tokens[: -2 if is_index else -1]
    current = gltf
    for token in parent_tokens:
        if current is None:
            return {"value": "", "isValid": False}
        # Mirrors the TS oracle's naive `current[token]`, which works
        # uniformly for both JS objects AND arrays (a numeric-string key
        # indexes an array exactly like a real index). A Python dict has no
        # such dual behavior — `current.get(token)` only ever works for
        # dicts, so a parent segment that is itself a glTF array index
        # (e.g. the "0" in "/meshes/0/primitives/0/material", stepping into
        # the top-level `meshes` LIST) needs an explicit list-indexing branch
        # or it silently resolves to None here, breaking every ref pointer
        # nested more than one property level deep.
        if isinstance(current, list):
            idx = int(token) if token.lstrip("-").isdigit() else None
            current = current[idx] if idx is not None and 0 <= idx < len(current) else None
        elif isinstance(current, dict):
            current = current.get(token)
        else:
            current = None
    if current is None:
        return {"value": "", "isValid": False}
    if is_index:
        sub = current.get(prop_token) if isinstance(current, dict) else None
        raw = sub[int(last)] if isinstance(sub, list) and 0 <= int(last) < len(sub) else None
    else:
        raw = current.get(prop_token) if isinstance(current, dict) else None
    if is_index and raw is not None and isinstance(raw, (dict, list)):
        return {"value": "/" + "/".join(tokens), "isValid": True}
    if not isinstance(raw, (int, float)) or isinstance(raw, bool):
        return {"value": "", "isValid": True}
    return {"value": f"/{collection}/{int(math.floor(raw))}", "isValid": True}


def _resolve_weights_length(gltf, node_index, mesh_index) -> dict:
    if node_index is not None:
        mesh_node_index = _find_mesh_node_index(gltf, node_index)
        nodes = (gltf or {}).get("nodes") or []
        mesh_node = nodes[mesh_node_index] if mesh_node_index is not None else None
        meshes = (gltf or {}).get("meshes") or []
        mesh = None
        if isinstance(mesh_node, dict) and isinstance(mesh_node.get("mesh"), (int, float)) and not isinstance(mesh_node.get("mesh"), bool):
            mi = int(mesh_node["mesh"])
            mesh = meshes[mi] if 0 <= mi < len(meshes) else None
        if not mesh:
            return {"value": 0, "isValid": False}
        target_count = _get_mesh_target_count(mesh)
        if isinstance(mesh_node.get("weights"), list):
            return {"value": len(mesh_node["weights"]), "isValid": True}
        if isinstance(mesh.get("weights"), list):
            return {"value": len(mesh["weights"]), "isValid": True}
        return {"value": target_count, "isValid": True}
    # `meshes/{}/weights.length` is not a pointer of this extension: invalid.
    return {"value": 0, "isValid": False}


def _is_number(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _resolve_pointer_value(gltf, resolved: str) -> dict:
    # glTF 2.1 core Object Model pointers (object_model_21.py), gated on minVersion >= 2.1.
    c21 = resolve_core21_pointer(gltf, resolved)
    if c21 is not None:
        return {"value": c21["value"], "isValid": c21["isValid"]}
    tokens = [_decode_token(t) for t in resolved.split("/") if t != ""]
    current = gltf
    node_index = None
    mesh_index = None
    nodes_top = (gltf or {}).get("nodes") if isinstance(gltf, dict) else None
    meshes_top = (gltf or {}).get("meshes") if isinstance(gltf, dict) else None
    for i, token in enumerate(tokens):
        if current is None:
            # ObjectModel.adoc: `*.length` of an array that is not defined is 0,
            # including the array of an extension object the asset lacks.
            if token.endswith(".length") and i >= 2 and tokens[i - 2] == "extensions" and i == len(tokens) - 1:
                return {"value": 0, "isValid": True}
            return {"value": None, "isValid": False}
        if token.endswith(".length"):
            base = token[: -len(".length")]
            if base == "weights":
                return _resolve_weights_length(gltf, node_index, mesh_index)
            if not isinstance(current, dict):
                return {"value": 0, "isValid": False}
            if base not in current or current[base] is None:
                return {"value": 0, "isValid": True}
            next_ = current[base]
            is_arr = isinstance(next_, list)
            return {"value": len(next_) if is_arr else 0, "isValid": is_arr}
        if (token == "matrix" or token == "globalMatrix") and node_index is not None:
            if token == "matrix":
                return {"value": _compute_local_matrix(nodes_top[node_index] if nodes_top else None), "isValid": True}
            return {"value": _compute_global_matrix(gltf, node_index, {}), "isValid": True}
        if token == "[]":
            return {"value": None, "isValid": False}

        # ObjectModel.adoc: a node with a static `matrix` has translation = last
        # column of the matrix; rotation and scale are undefined.
        if node_index is not None and nodes_top is not None and current is nodes_top[node_index] and _has_static_matrix(current) \
                and token in ("translation", "rotation", "scale"):
            if token == "translation":
                return {"value": [float(current["matrix"][12]), float(current["matrix"][13]), float(current["matrix"][14])], "isValid": True}
            return {"value": None, "isValid": False}

        if node_index is not None and nodes_top is not None and current is nodes_top[node_index] and (not isinstance(current, dict) or token not in current):
            if token == "translation":
                return {"value": [0.0, 0.0, 0.0], "isValid": True}
            if token == "rotation":
                return {"value": [0.0, 0.0, 0.0, 1.0], "isValid": True}
            if token == "scale":
                return {"value": [1.0, 1.0, 1.0], "isValid": True}

        weights_handled = False
        if token == "weights":
            next_token = tokens[i + 1] if i + 1 < len(tokens) else None
            has_index = next_token is not None and next_token.lstrip("-").isdigit()
            if not has_index:
                return {"value": None, "isValid": False}
            if node_index is not None:
                mesh_node_index = _find_mesh_node_index(gltf, node_index)
                mesh_node = nodes_top[mesh_node_index] if mesh_node_index is not None else None
                mesh = None
                if isinstance(mesh_node, dict) and _is_number(mesh_node.get("mesh")):
                    mi = int(mesh_node["mesh"])
                    mesh = meshes_top[mi] if meshes_top and 0 <= mi < len(meshes_top) else None
                if not mesh:
                    return {"value": None, "isValid": False}
                target_count = _get_mesh_target_count(mesh)
                if isinstance(mesh_node.get("weights"), list):
                    current = mesh_node["weights"]
                    weights_handled = True
                elif isinstance(mesh.get("weights"), list):
                    current = mesh["weights"]
                    weights_handled = True
                elif target_count > 0:
                    current = [0.5] * target_count
                    weights_handled = True
                else:
                    return {"value": None, "isValid": False}
            elif mesh_index is not None:
                # `/meshes/{}/weights/N` is not a pointer of this extension.
                return {"value": None, "isValid": False}

        if not weights_handled:
            if token.lstrip("-").isdigit() and isinstance(current, list):
                index = int(token)
                if index < 0 or index >= len(current):
                    return {"value": None, "isValid": False}
                next_ = current[index]
                if next_ is not None:
                    if nodes_top is not None and 0 <= index < len(nodes_top) and next_ is nodes_top[index]:
                        node_index = index
                    if meshes_top is not None and 0 <= index < len(meshes_top) and next_ is meshes_top[index]:
                        mesh_index = index
                current = next_
            else:
                current = current.get(token) if isinstance(current, dict) else None
    return {"value": current, "isValid": current is not None}


def _set_pointer_value(gltf, resolved: str, value) -> bool:
    tokens = [_decode_token(t) for t in resolved.split("/") if t != ""]
    current = gltf
    parent = None
    parent_key = None
    node_index = None
    mesh_index = None
    nodes_top = (gltf or {}).get("nodes") if isinstance(gltf, dict) else None
    meshes_top = (gltf or {}).get("meshes") if isinstance(gltf, dict) else None
    for i, token in enumerate(tokens):
        is_last = i == len(tokens) - 1
        if token.endswith(".length") or token == "globalMatrix":
            return False
        if token == "matrix" and is_last and node_index is not None:
            gltf["nodes"][node_index]["matrix"] = value
            return True
        # Static-matrix node: translation writes the matrix's last column,
        # rotation / scale are undefined pointers (ObjectModel.adoc).
        if is_last and node_index is not None and nodes_top is not None and current is nodes_top[node_index] \
                and _has_static_matrix(current) and token in ("translation", "rotation", "scale"):
            if token != "translation" or not isinstance(value, list) or len(value) != 3:
                return False
            nxt = [float(x) for x in current["matrix"]]
            nxt[12], nxt[13], nxt[14] = value[0], value[1], value[2]
            current["matrix"] = nxt
            return True
        next_token = tokens[i + 1] if i + 1 < len(tokens) else None
        next_is_index = next_token is not None and next_token.lstrip("-").isdigit()

        if token == "weights":
            if not next_is_index:
                return False
            if node_index is not None:
                mesh_node_index = _find_mesh_node_index(gltf, node_index)
                mesh_node = nodes_top[mesh_node_index] if mesh_node_index is not None else None
                mesh = None
                if isinstance(mesh_node, dict) and _is_number(mesh_node.get("mesh")):
                    mi = int(mesh_node["mesh"])
                    mesh = meshes_top[mi] if meshes_top and 0 <= mi < len(meshes_top) else None
                if not mesh:
                    return False
                target_count = _get_mesh_target_count(mesh)
                if target_count == 0:
                    return False
                if not isinstance(mesh_node.get("weights"), list):
                    mesh_node["weights"] = list(mesh["weights"]) if isinstance(mesh.get("weights"), list) else [0.5] * target_count
                next_weights = []
                for k in range(target_count):
                    item = mesh_node["weights"][k] if k < len(mesh_node["weights"]) else None
                    num = item if _is_number(item) else None
                    next_weights.append(float(num) if num is not None and num == num and not math.isinf(num) else 0.0)
                mesh_node["weights"] = next_weights
                current = mesh_node["weights"]
            elif mesh_index is not None:
                mesh = meshes_top[mesh_index] if meshes_top and 0 <= mesh_index < len(meshes_top) else None
                if not mesh:
                    return False
                target_count = _get_mesh_target_count(mesh)
                if target_count == 0:
                    return False
                if not isinstance(mesh.get("weights"), list):
                    mesh["weights"] = [0.5] * target_count
                next_weights = []
                for k in range(target_count):
                    item = mesh["weights"][k] if k < len(mesh["weights"]) else None
                    num = item if _is_number(item) else None
                    next_weights.append(float(num) if num is not None and num == num and not math.isinf(num) else 0.0)
                mesh["weights"] = next_weights
                current = mesh["weights"]
            else:
                return False
        else:
            if token.lstrip("-").isdigit():
                index = int(token)
                if not isinstance(current, list):
                    next_ = []
                    if parent is not None and parent_key is not None:
                        parent[parent_key] = next_
                    current = next_
                if is_last:
                    while len(current) <= index:
                        current.append(None)
                    current[index] = value
                else:
                    while len(current) <= index:
                        current.append(None)
                    if current[index] is None:
                        current[index] = {}
                    parent = current
                    parent_key = index
                    current = current[index]
                    if nodes_top is not None and 0 <= index < len(nodes_top) and current is nodes_top[index]:
                        node_index = index
                    if meshes_top is not None and 0 <= index < len(meshes_top) and current is meshes_top[index]:
                        mesh_index = index
            else:
                if not isinstance(current, dict):
                    next_ = {}
                    if parent is not None and parent_key is not None:
                        parent[parent_key] = next_
                    current = next_
                if is_last:
                    current[token] = value
                else:
                    if current.get(token) is None:
                        current[token] = [] if next_is_index else {}
                    parent = current
                    parent_key = token
                    current = current[token]
    return True


# JS-like Number-to-String conversion for an int-kind pointer template
# param's substituted value. NOT plain `str(v)`: an int-typed value that
# happens to arrive as a Python FLOAT holding a whole number (e.g. `0.0`)
# stringifies with a trailing ".0" (`str(0.0) == "0.0"`), which then fails
# every downstream digit-only pointer-token check in this file and silently
# breaks the whole pointer resolution — the exact same failure mode the Lua
# backend's pointer.lua documents needing `string.format("%.0f", v)` for
# (there: Lua's forced-float-literal numeral convention triggers it; here:
# Python's int/float distinction can independently produce a bare float
# wherever a value happens to flow through one before reaching a pointer
# call — e.g. hand-authored diagnostic/test code, or any future emitter path
# that doesn't preserve the int/float distinction as strictly as emit-py's
# constLiteral currently does). JS's `String(0.0) === "0"` has no such
# footgun (JS has only one numeric type), which is why the TS oracle this
# mirrors gets away with a plain `String(v)`.
def _js_like_str(v) -> str:
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, float):
        if v != v:
            return "NaN"
        if v == math.inf:
            return "Infinity"
        if v == -math.inf:
            return "-Infinity"
        if v == int(v) and abs(v) < 1e16:
            return str(int(v))
        return repr(v)
    return str(v)


# Substitutes evaluated template parameters into a "/nodes/[nodeIndex]/mesh"
# -style pointer template. Returns None on failure.
def _build_effective_pointer(pointer: str, args: dict):
    out = []
    for segment in pointer.split("/"):
        if segment.startswith("[") and segment.endswith("]") and len(segment) > 2:
            key = _decode_token(segment[1:-1])
            v = args.get(key, 0)
            out.append(_js_like_str(v) if v is not None else "0")
            continue
        if segment.startswith("{") and segment.endswith("}") and len(segment) > 2:
            key = _decode_token(segment[1:-1])
            raw = args.get(key)
            ref = "" if raw is None else str(raw)
            if not ref:
                return None
            if ref.startswith("delay:") or ref.startswith("event:"):
                out.append(ref)
                continue
            slash = ref.rfind("/")
            if slash < 0:
                return None
            prefix = ref[:slash]
            idx = ref[slash + 1:]
            if "/".join(out) != prefix or not idx.isdigit():
                return None
            out.append(idx)
            continue
        out.append(segment)
    return "/".join(out)


def _extract_pointer_params(pointer: str) -> list:
    params = []
    for segment in pointer.split("/"):
        if segment.startswith("[") and segment.endswith("]") and len(segment) > 2:
            params.append({"name": _decode_token(segment[1:-1]), "kind": "int"})
        elif segment.startswith("{") and segment.endswith("}") and len(segment) > 2:
            params.append({"name": _decode_token(segment[1:-1]), "kind": "ref"})
    return params


_VALUE_TYPE_LENGTHS = {"float2": 2, "float3": 3, "float4": 4, "float2x2": 4, "float3x3": 9, "float4x4": 16}


def _value_matches_type(value, t: str) -> bool:
    if t == "bool":
        return isinstance(value, bool)
    if t == "int":
        return _is_number(value) and value == value and not math.isinf(value) and math.floor(value) == value
    if t == "float":
        return _is_number(value) and value == value and not math.isinf(value)
    expected = _VALUE_TYPE_LENGTHS.get(t)
    if expected is not None:
        if not isinstance(value, list) or len(value) != expected:
            return False
        return all(_is_number(v) and v == v and not math.isinf(v) for v in value)
    return False


_NAN = float("nan")


# Type-default raw value (spec "Custom Variable Types": NaN for every float
# component, false, 0, null reference). Mirrors kernel defaultValue().
def _default_raw(t: str):
    return {
        "bool": False, "int": 0, "float": _NAN,
        "float2": [_NAN] * 2, "float3": [_NAN] * 3, "float4": [_NAN] * 4,
        "float2x2": [_NAN] * 4, "float3x3": [_NAN] * 9, "float4x4": [_NAN] * 16,
        "ref": "",
    }.get(t)


# --- pointer/set validation (mirror of kernel pointer-write.ts) ---
def _is_read_only_pointer(resolved: str) -> bool:
    if "/extensions/KHR_interactivity/" in resolved:
        return True
    info = core21_pointer_info(resolved)
    if info is not None and info[1]:
        return True
    tokens = [x for x in resolved.split("/") if x]
    last = tokens[-1] if tokens else ""
    return last.endswith(".length") or last == "globalMatrix"


def _property_accepts_signature(current, signature: str) -> bool:
    if isinstance(current, bool):
        return signature == "bool"
    if isinstance(current, (int, float)):
        return signature in ("int", "float")
    if isinstance(current, list):
        n = len(current)
        if n == 2:
            return signature == "float2"
        if n == 3:
            return signature == "float3"
        if n == 4:
            return signature in ("float4", "float2x2")
        if n == 9:
            return signature == "float3x3"
        if n == 16:
            return signature == "float4x4"
    return False


_OPTIONAL_PARENT_TOKENS = {"pbrMetallicRoughness", "weights", "translation", "rotation", "scale", "extras"}


def _can_write_pointer(gltf, resolved: str, signature: str, ext=None) -> bool:
    if _is_read_only_pointer(resolved):
        return False
    info = core21_pointer_info(resolved)
    if info is not None:
        return _resolve_pointer_value(gltf, resolved)["isValid"] and info[0] == signature
    # Object Model table: template matched, indices in range, rw, exact type.
    # Pointers into `extras` stay with the generic walk.
    if gltf is not None and not is_extras_pointer(resolved):
        entry = resolve_object_model_entry(gltf, resolved, ext)
        if entry is None or entry["access"] != "rw" or entry["type"] != signature:
            return False
    # ObjectModel.adoc: with a static `matrix`, a node's rotation and scale pointers are undefined.
    m_trs = re.match(r"^/nodes/(\d+)/(rotation|scale)$", resolved)
    if m_trs and isinstance(gltf, dict):
        nodes = gltf.get("nodes")
        i_node = int(m_trs.group(1))
        if isinstance(nodes, list) and i_node < len(nodes) and _has_static_matrix(nodes[i_node]):
            return False
    raw = [x for x in resolved.split("/") if x]
    for k in range(1, len(raw)):
        prefix = "/" + "/".join(raw[:k])
        optional = (
            raw[k - 1] in _OPTIONAL_PARENT_TOKENS
            or raw[k - 1] == "extensions"
            or (k >= 2 and raw[k - 2] == "extensions")
        )
        if not _resolve_pointer_value(gltf, prefix)["isValid"] and not optional:
            return False
    current = _resolve_pointer_value(gltf, resolved)
    if current["isValid"] and not _property_accepts_signature(current["value"], signature):
        return False
    return True


# Extensions this runtime implements; used by the asset/extensions/{name}/
# enabled capability pointer (KHR_interactivity §4.2.1).
_SUPPORTED_EXTENSIONS = {
    "KHR_interactivity", "KHR_node_visibility", "KHR_node_selectability",
    "KHR_node_hoverability", "KHR_animation_pointer", "KHR_lights_punctual",
}

# Runtime limits reported through /extensions/KHR_interactivity/limits/* (§4.2.2).
_RUNTIME_LIMITS = {
    "maxActiveAnimations": 32, "maxActiveDelays": 64,
    "maxActivePropertyInterpolations": 64, "maxActiveVariableInterpolations": 64,
}

_ANIM_PROPS = {"isPlaying", "minTime", "maxTime", "playhead", "virtualPlayhead"}

_EXT_ENABLED_RE = re.compile(r"^/extensions/KHR_interactivity/asset/extensions/([^/]+)/enabled$")
_LIMIT_RE = re.compile(r"^/extensions/KHR_interactivity/limits/([^/]+)$")
_ANIM_RE = re.compile(r"^/animations/(\d+)/extensions/KHR_interactivity/(.+)$")


_CAMERA_PREFIX = "/extensions/KHR_interactivity/activeCamera/"
_CAMERA_PROJ_RE = re.compile(r"^(perspective|orthographic)/(\w+)$")


# Mirror of kernel readActiveCameraPointer: returns (type, flat value list) or None.
def _read_active_camera_pointer(host, resolved: str):
    if not resolved.startswith(_CAMERA_PREFIX):
        return None
    path = resolved[len(_CAMERA_PREFIX):]
    if path == "position":
        pos = host.get("activeCameraPosition")
        return "float3", list(pos) if pos else [_NAN] * 3
    if path == "rotation":
        rot = host.get("activeCameraRotation")
        return "float4", list(rot) if rot else [_NAN] * 4
    m = _CAMERA_PROJ_RE.match(path)
    if not m:
        return None
    kind, prop = m.group(1), m.group(2)
    allowed = ["aspectRatio", "yfov", "znear", "zfar"] if kind == "perspective" else ["xmag", "ymag", "znear", "zfar"]
    if prop not in allowed:
        return None
    projection = host.get("activeCameraProjection")
    if not projection or projection.get("type") != kind:
        return "float", [_NAN]
    return "float", [projection[prop]]


def _resolve_virtual_pointer(host, resolved: str, t: str):
    camera = _read_active_camera_pointer(host, resolved)
    if camera is not None:
        # Always valid (NaN components when no camera / other projection kind).
        if t != camera[0]:
            return {"value": _default_raw(t), "isValid": False}
        return {"value": camera[1][0] if camera[0] == "float" else camera[1], "isValid": True}
    if resolved in ("/extensions/KHR_interactivity/asset/majorVersion", "/extensions/KHR_interactivity/asset/minorVersion"):
        if t != "int":
            return {"value": _default_raw(t), "isValid": False}
        major, minor = asset_capability_version(host.get("gltf"))
        return {"value": major if resolved.endswith("majorVersion") else minor, "isValid": True}
    m = _EXT_ENABLED_RE.match(resolved)
    if m:
        if t != "bool":
            return {"value": _default_raw(t), "isValid": False}
        name = m.group(1)
        used = (host.get("gltf") or {}).get("extensionsUsed")
        is_used = isinstance(used, list) and name in used
        enabled = bool(name in _SUPPORTED_EXTENSIONS and (name == "KHR_interactivity" or is_used))
        # Spec "Asset Capabilities": the pointer only exists for used+supported
        # extensions; otherwise it does not resolve.
        if not enabled:
            return {"value": _default_raw(t), "isValid": False}
        return {"value": True, "isValid": True}
    m = _LIMIT_RE.match(resolved)
    if m:
        limit = _RUNTIME_LIMITS.get(m.group(1))
        if limit is None or t != "int":
            return {"value": _default_raw(t), "isValid": False}
        return {"value": limit, "isValid": True}
    m = _ANIM_RE.match(resolved)
    if m and m.group(2) in _ANIM_PROPS:
        index = int(m.group(1))
        prop = m.group(2)
        animations = (host.get("gltf") or {}).get("animations") or []
        animation = animations[index] if 0 <= index < len(animations) else None
        if not animation:
            return {"value": _default_raw(t), "isValid": False}
        if prop == "isPlaying":
            if t != "bool":
                return {"value": _default_raw(t), "isValid": False}
            return {"value": host["isAnimationPlaying"](index), "isValid": True}
        if t != "float":
            return {"value": _default_raw(t), "isValid": False}
        if prop in ("minTime", "maxTime"):
            from .animation import get_animation_time_range

            min_v, max_v = get_animation_time_range({"gltf": host.get("gltf")}, index)
            return {"value": min_v if prop == "minTime" else max_v, "isValid": True}
        state = host["getAnimationPlayhead"](index)
        return {"value": state["playhead"] if prop == "playhead" else state["virtualPlayhead"], "isValid": True}
    return None


def ptr_get(host: dict, pointer: str, args: dict, t: str) -> dict:
    if not host.get("gltf"):
        return {"value": _default_raw(t), "isValid": False}
    params = _extract_pointer_params(pointer)
    for p in params:
        if p["kind"] == "int":
            raw = args.get(p["name"])
            num = raw if _is_number(raw) else None
            if num is None or num != num or math.isinf(num) or num < 0:
                return {"value": _default_raw(t), "isValid": False}
    # Runtime reference validation pointers resolve against runtime state, not
    # the glTF asset (KHR_interactivity Delay/Event References).
    if re.match(r"^/extensions/KHR_interactivity/delays/\{[^}]+\}$", pointer):
        ref = str(next(iter(args.values()), "")) if args else ""
        if t == "ref" and host["isDelayActive"](ref):
            return {"value": ref, "isValid": True}
        return {"value": _default_raw(t), "isValid": False}
    if re.match(r"^/extensions/KHR_interactivity/events/\{[^}]+\}$", pointer):
        ref = str(next(iter(args.values()), "")) if args else ""
        if t == "ref" and ref.startswith("event:"):
            return {"value": ref, "isValid": True}
        return {"value": _default_raw(t), "isValid": False}
    resolved = _build_effective_pointer(pointer, args)
    if resolved is None:
        return {"value": _default_raw(t), "isValid": False}
    virtual = _resolve_virtual_pointer(host, resolved, t)
    if virtual is not None:
        return virtual
    c21 = resolve_core21_pointer(host.get("gltf"), resolved)
    if c21 is not None:
        if not c21["isValid"] or c21["type"] != t:
            return {"value": _default_raw(t), "isValid": False}
        return {"value": c21["value"], "isValid": True}
    gate = gate_object_model_get(host.get("gltf"), resolved, t, host.get("objectModelExtensions"))
    if gate is None:
        return {"value": _default_raw(t), "isValid": False}
    if t == "ref":
        if gate == "extras":
            return _resolve_pointer_ref(host.get("gltf"), resolved)
        return resolve_om_ref(host.get("gltf"), resolved)
    result = _resolve_pointer_value(host.get("gltf"), resolved)
    if not result["isValid"] or not _value_matches_type(result["value"], t):
        return {"value": _default_raw(t), "isValid": False}
    return {"value": result["value"], "isValid": True}


def ptr_set(host: dict, pointer: str, args: dict, t: str, value) -> bool:
    if not host.get("gltf"):
        return False
    if not _value_matches_type(value, t):
        return False
    params = _extract_pointer_params(pointer)
    for p in params:
        if p["kind"] == "int":
            raw = args.get(p["name"])
            num = raw if _is_number(raw) else None
            if num is None or num != num or math.isinf(num) or num < 0:
                return False
        else:
            s = args.get(p["name"])
            if not s:
                return False
    resolved = _build_effective_pointer(pointer, args)
    if resolved is None:
        return False
    # Spec pointer/set step 4 (kernel pointer-write.ts canWritePointer).
    if not _can_write_pointer(host["gltf"], resolved, t, host.get("objectModelExtensions")):
        return False
    ok = _set_pointer_value(host["gltf"], resolved, value)
    if ok:
        # Spec pointer/set step 5: kill any in-flight pointer/interpolate
        # targeting this same fully-resolved pointer string — the same one
        # ptr_interp_prepare keys its scheduler table entries on — so its
        # done flow never fires. Not called on a failed/rejected set, or by
        # write_pointer_raw (the scheduler's OWN interpolation-tick writes,
        # which must never self-kill).
        if host.get("killPointerInterp"):
            host["killPointerInterp"](resolved)
        if host.get("onPointerSet"):
            host["onPointerSet"](resolved, value)
    return ok


# Writes an already-resolved (no template substitution needed) pointer path
# straight into the document — used by the scheduler's setPointer effect.
def write_pointer_raw(gltf, resolved_pointer: str, value) -> bool:
    return _set_pointer_value(gltf, resolved_pointer, value)


# Resolves + validates a pointer/interpolate target exactly like
# interpreter.ts's handlePointerInterpolate. Returns None on failure.
def ptr_interp_prepare(host: dict, pointer: str, args: dict, t: str):
    if not host.get("gltf"):
        return None
    params = _extract_pointer_params(pointer)
    for p in params:
        if p["kind"] == "int":
            raw = args.get(p["name"])
            num = raw if _is_number(raw) else None
            if num is None or num != num or math.isinf(num) or num < 0:
                return None
        else:
            s = args.get(p["name"])
            if not s:
                return None
    resolved = _build_effective_pointer(pointer, args)
    if resolved is None:
        return None
    result = _resolve_pointer_value(host.get("gltf"), resolved)
    if not result["isValid"] or not _value_matches_type(result["value"], t) or _is_read_only_pointer(resolved):
        return None
    if not _can_write_pointer(host.get("gltf"), resolved, t, host.get("objectModelExtensions")):
        return None
    value = result["value"]
    start_value = [float(x) for x in value] if isinstance(value, list) else [float(value)]
    return {"resolved": resolved, "startValue": start_value}
