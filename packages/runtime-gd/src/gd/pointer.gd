# JSON Pointer Template resolver for compiled rt.ptr_get/rt.ptr_set calls.
# Transcribed from packages/runtime-py/src/py/gltfi_runtime/pointer.py (itself
# transcribed from packages/runtime-lib/src/pointer.ts): plain property/array
# traversal, TRS defaults, node matrix/globalMatrix (get + set), morph-target
# weights (get + set), ref-typed sibling-collection reads, and the
# KHR_interactivity host-fed/runtime virtual pointers. 0-based throughout,
# same as pointer.py — glTF JSON documents decode to native GDScript
# Dictionary/Array via JSON.parse_string, so there's no array-index-base
# conversion needed anywhere in this file (unlike the Lua backend's
# pointer.lua, which needs "+1" nearly everywhere it touches a decoded-JSON
# array). GDScript Dictionary/Array stand in for Python's dict/list
# throughout; String for str; null for None.
extends RefCounted

const Kmath = preload("res://kmath.gd")
const AnimMod = preload("res://animation.gd")

# Object Model pointer table (generated from packages/kernel/src/object-model-table.ts by
# scripts/gen-om-table.mjs; rows are "shape|type|access", `#` = any index segment).
# BEGIN GENERATED OM TABLE
const OM_TABLE_ROWS: Array = [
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


# --- Object Model table rules (port of kernel/src/object-model-table.ts):
# 1. a resolved pointer must match a table template (else unresolvable:
#    pointer/get -> isValid false, pointer/set -> err), except pointers under
#    `extras`; 2. every array index must be inside its array; 3. the matched
#    template's type must equal the node's configured type and pointer/set
#    targets must not be read-only. ---

static var _om_by_shape: Dictionary = {}

static func _om_table() -> Dictionary:
	if _om_by_shape.is_empty():
		for row in OM_TABLE_ROWS:
			var parts: PackedStringArray = String(row).split("|")
			_om_by_shape[parts[0]] = {"shape": parts[0], "type": parts[1], "access": parts[2]}
	return _om_by_shape


static func _om_split(resolved: String) -> Array:
	var out := []
	for t in resolved.split("/"):
		if t != "":
			out.append(_decode_token(t))
	return out


static func _om_is_index(token: String) -> bool:
	if token.is_empty():
		return false
	for i in range(token.length()):
		var c := token.unicode_at(i)
		if c < 48 or c > 57:
			return false
	return true


# Replaces every all-digit segment with `#`.
static func om_shape(resolved: String) -> String:
	var parts := []
	for t in _om_split(resolved):
		parts.append("#" if _om_is_index(t) else t)
	return "/" + "/".join(parts)


static func is_extras_pointer(resolved: String) -> bool:
	return _om_split(resolved).has("extras")


# Extension Object Model templates (draft / vendor extensions): builds the
# instance-scoped shape -> entry Dictionary a host passes to Engine.new as
# `object_model_extensions` (an Array of {"template","type","access",
# "extension"} Dictionaries). Mirrors kernel ObjectModelRegistry.register.
# GDScript has no exceptions: a malformed row, a row shadowing a built-in
# template, a row outside /extensions/<extension>/ or a KHR_interactivity row
# reports through push_error and NOTHING is registered (an empty Dictionary
# is returned), matching the other runtimes' atomic failure.
const _OM_TYPES := ["bool", "int", "float", "float2", "float3", "float4", "float4x4", "ref"]


static func _om_template_to_shape(template) -> String:
	if not (template is String) or not template.begins_with("/") or template.length() < 2:
		return ""
	var out := []
	for seg in template.substr(1).split("/"):
		if seg == "":
			return ""
		var inner: String = seg.substr(1, seg.length() - 2)
		var placeholder: bool = seg.length() >= 2 and ((seg.begins_with("{") and seg.ends_with("}")) or (seg.begins_with("[") and seg.ends_with("]"))) \
			and not (inner.contains("{") or inner.contains("}") or inner.contains("[") or inner.contains("]"))
		out.append("#" if placeholder else seg)
	return "/" + "/".join(out)


static func build_om_extensions(rows) -> Dictionary:
	var out := {}
	if rows == null:
		return out
	for row in rows:
		var ext = row.get("extension")
		var template = row.get("template")
		var err := ""
		if not (ext is String) or ext == "":
			err = "has no extension name"
		elif ext == "KHR_interactivity":
			err = "KHR_interactivity pointers are runtime-defined and cannot be registered"
		elif not _OM_TYPES.has(row.get("type")):
			err = "has unsupported type %s" % str(row.get("type"))
		elif row.get("access") != "rw" and row.get("access") != "ro":
			err = "access must be rw or ro"
		var shape := _om_template_to_shape(template)
		if err == "" and shape == "":
			err = "is not a valid template"
		if err == "" and not shape.contains("/extensions/%s/" % ext):
			err = "must sit under /extensions/%s/" % ext
		if err == "" and _om_table().has(shape):
			err = "shadows a built-in template"
		if err == "" and out.has(shape) and out[shape]["extension"] != ext:
			err = "is already registered by %s" % out[shape]["extension"]
		if err != "":
			push_error("Object Model row %s %s" % [str(template), err])
			return {}
		out[shape] = {"shape": shape, "type": row["type"], "access": row["access"], "extension": ext}
	return out


# Table entry {shape,type,access} or null (built-in table first, then the
# instance's extension rows `om_ext`).
static func lookup_object_model_pointer(resolved: String, om_ext = null):
	var shape := om_shape(resolved)
	var entry = _om_table().get(shape)
	if entry == null and om_ext != null:
		entry = om_ext.get(shape)
	return entry


# One step of JS-like `cur?.[token]` over decoded JSON.
static func _om_step(cur, token: String):
	if cur is Dictionary:
		return cur.get(token)
	if cur is Array and _om_is_index(token):
		var i := token.to_int()
		if i < cur.size():
			return cur[i]
	return null


static func om_indices_in_range(gltf, resolved: String) -> bool:
	var tokens := _om_split(resolved)
	var cur = gltf
	for i in range(tokens.size()):
		var token: String = tokens[i]
		if token.ends_with(".length"):
			return true
		if _om_is_index(token):
			if i > 0 and tokens[i - 1] == "weights":
				return true
			var index := token.to_int()
			if not (cur is Array) or index >= cur.size():
				return false
			cur = cur[index]
		else:
			cur = _om_step(cur, token)
	return true


const _OM_LIGHTS := "/extensions/KHR_lights_punctual/lights"
const _OM_REF_TARGETS := {
	"camera": "/cameras", "mesh": "/meshes", "skin": "/skins", "material": "/materials",
	"skeleton": "/nodes", "light": _OM_LIGHTS, "scene": "/scenes",
}
const _OM_REF_ARRAYS := {"children": "/nodes", "nodes": "/nodes", "joints": "/nodes"}


static func _om_collection_length(gltf, collection: String) -> int:
	var cur = gltf
	for token in collection.split("/"):
		if token != "":
			cur = _om_step(cur, token)
	return cur.size() if cur is Array else 0


static func _om_walk(gltf, tokens: Array):
	var cur = gltf
	for token in tokens:
		cur = _om_step(cur, token)
	return cur


static func _om_num_str(v) -> String:
	var f := float(v)
	if f == floor(f) and absf(f) < 1e15:
		return str(int(f))
	return str(f)


# Value of a `ref`-typed template: "/collection/index" strings. Callers must
# have checked om_indices_in_range first.
static func resolve_om_ref(gltf, resolved: String) -> Dictionary:
	var tokens := _om_split(resolved)
	var invalid := {"value": "", "isValid": false}
	if tokens.is_empty():
		return invalid
	var last: String = tokens[tokens.size() - 1]
	if _om_is_index(last):
		var parent_name: String = tokens[tokens.size() - 2] if tokens.size() >= 2 else ""
		var target = _OM_REF_ARRAYS.get(parent_name)
		if target != null and tokens.size() > 2:
			var cur = _om_walk(gltf, tokens)
			if not _is_number(cur) or cur >= _om_collection_length(gltf, target):
				return invalid
			return {"value": "%s/%s" % [target, _om_num_str(cur)], "isValid": true}
		return {"value": "/" + "/".join(tokens), "isValid": true}
	if last == "parent":
		var node_index := String(tokens[1]).to_int() if tokens.size() > 1 else 0
		var nodes = gltf.get("nodes") if gltf is Dictionary else null
		if not (nodes is Array):
			nodes = []
		for i in range(nodes.size()):
			var children = nodes[i].get("children") if nodes[i] is Dictionary else null
			if children is Array:
				for c in children:
					if _is_number(c) and c == node_index:
						return {"value": "/nodes/%d" % i, "isValid": true}
		return invalid
	var target2 = _OM_REF_TARGETS.get(last)
	if target2 == null:
		return invalid
	var cur2 = _om_walk(gltf, tokens)
	if not _is_number(cur2) or cur2 < 0 or cur2 >= _om_collection_length(gltf, target2):
		return invalid
	return {"value": "%s/%s" % [target2, _om_num_str(cur2)], "isValid": true}


# Structural gate shared by pointer/get and pointer/set: matched entry or null.
static func resolve_object_model_entry(gltf, resolved: String, om_ext = null):
	if is_extras_pointer(resolved):
		return null
	var entry = lookup_object_model_pointer(resolved, om_ext)
	if entry == null or not om_indices_in_range(gltf, resolved):
		return null
	return entry


# pointer/get gate (spec step 4): entry Dictionary, the string "extras"
# (generic walk) or null (unresolvable / type mismatch). `/scene` may still
# be read as `int` (pinned Khronos corpus compatibility shim).
static func gate_object_model_get(gltf, resolved: String, sig: String, om_ext = null):
	if is_extras_pointer(resolved):
		return "extras"
	var entry = resolve_object_model_entry(gltf, resolved, om_ext)
	if entry != null and entry["shape"] == "/scene" and sig == "int":
		return entry
	return entry if (entry != null and entry["type"] == sig) else null


static func _decode_token(token: String) -> String:
	return token.replace("~1", "/").replace("~0", "~")


static func _has_static_matrix(node) -> bool:
	return node is Dictionary and node.get("matrix") is Array and node["matrix"].size() == 16


static func _compute_local_matrix(node) -> Array:
	if node is Dictionary and node.get("matrix") is Array and node["matrix"].size() == 16:
		var out := []
		for x in node["matrix"]:
			out.append(float(x))
		return out
	var t = [0.0, 0.0, 0.0]
	var r = [0.0, 0.0, 0.0, 1.0]
	var s = [1.0, 1.0, 1.0]
	if node is Dictionary:
		if node.get("translation") is Array:
			t = node["translation"]
		if node.get("rotation") is Array:
			r = node["rotation"]
		if node.get("scale") is Array:
			s = node["scale"]
	return Kmath.mat4Compose(t, r, s)


static func _find_parent(gltf, node_index: int) -> int:
	var nodes = (gltf if gltf is Dictionary else {}).get("nodes", []) if gltf != null else []
	if not (nodes is Array):
		nodes = []
	for i in range(nodes.size()):
		var node = nodes[i]
		var children = node.get("children") if node is Dictionary else null
		if children is Array:
			# NOT `children.has(node_index)`: GDScript's `Array.has()`/
			# `Dictionary.has()` do STRICT type-and-value matching, not
			# numeric equality — `[4.0].has(4)` is FALSE even though
			# `4.0 == 4` is true (confirmed empirically; this was a real bug
			# caught by the conformance suite's Extras/Matrix_Updates asset:
			# every "children" array here is JSON-sourced, hence ALWAYS
			# floats, while `node_index` is a genuine GDScript int, so
			# `.has()` silently never matched and every multi-level
			# globalMatrix walk silently stopped at the first parent). A
			# manual loop with `==` (which DOES compare int/float
			# numerically) is the correct, general fix.
			for c in children:
				if c == node_index:
					return i
	return -1


static func _compute_global_matrix(gltf, node_index: int, cache: Dictionary) -> Array:
	var cached = cache.get(node_index)
	if cached != null:
		return cached
	var nodes = (gltf if gltf is Dictionary else {}).get("nodes", []) if gltf != null else []
	if not (nodes is Array):
		nodes = []
	var local = _compute_local_matrix(nodes[node_index] if node_index >= 0 and node_index < nodes.size() else null)
	var parent = _find_parent(gltf, node_index)
	var global_matrix = Kmath.mat4Mul(_compute_global_matrix(gltf, parent, cache), local) if parent >= 0 else local
	cache[node_index] = global_matrix
	return global_matrix


static func _get_mesh_target_count(mesh) -> int:
	var primitives = mesh.get("primitives") if mesh is Dictionary else null
	if not (primitives is Array) or primitives.size() == 0:
		return 0
	var targets = primitives[0].get("targets") if primitives[0] is Dictionary else null
	return targets.size() if targets is Array else 0


static func _find_mesh_node_index(gltf, start_index: int):
	var nodes = (gltf if gltf is Dictionary else {}).get("nodes") if gltf != null else null
	if not (nodes is Array) or start_index < 0 or start_index >= nodes.size():
		return null
	var visited := {}
	var queue = [start_index]
	var qi := 0
	while qi < queue.size():
		var index = queue[qi]
		qi += 1
		if index != null and not visited.has(index):
			visited[index] = true
			var node = nodes[index] if index >= 0 and index < nodes.size() else null
			if node is Dictionary and _is_number(node.get("mesh")):
				return index
			var children = node.get("children") if node is Dictionary else null
			if children is Array:
				for c in children:
					if _is_number(c):
						queue.append(int(c))
	return null


# A pointer addressing a property whose value is an index into a sibling
# top-level collection resolves (when read with type "ref") to a reference to
# that collection element.
const _REF_COLLECTIONS := {
	"mesh": "meshes", "camera": "cameras", "skin": "skins", "material": "materials",
	"scene": "scenes", "node": "nodes", "children": "nodes", "parent": "nodes",
	"nodes": "nodes", "joints": "nodes", "skeleton": "nodes", "animations": "animations",
	"meshes": "meshes", "cameras": "cameras", "skins": "skins", "materials": "materials",
	"scenes": "scenes", "lights": "lights",
}


static func _resolve_pointer_ref(gltf, resolved: String) -> Dictionary:
	var tokens := []
	for t in resolved.split("/"):
		if t != "":
			tokens.append(_decode_token(t))
	if tokens.size() == 0:
		return {"value": "", "isValid": false}
	var last = tokens[tokens.size() - 1]
	var is_index = last.is_valid_int() and not last.begins_with("-")
	# Python's `tokens[-2]` raises (crashes) here if is_index is true but
	# tokens has fewer than 2 elements (a single bare-digit pointer, e.g.
	# resolved == "/5" -- not producible by any real KHR_interactivity
	# pointer template, whose segments always carry a real property name
	# before an index). GDScript has no catchable equivalent (an out-of-
	# range Array `[]` read is a fatal SCRIPT ERROR that hangs the headless
	# runtime rather than raising), so this guard fails gracefully instead
	# of hanging for that unreachable-in-practice case.
	if is_index and tokens.size() < 2:
		return {"value": "", "isValid": false}
	var prop_token = tokens[-2] if is_index else last
	if not _REF_COLLECTIONS.has(prop_token):
		return {"value": "", "isValid": false}
	var collection = _REF_COLLECTIONS[prop_token]
	var parent_tokens = tokens.slice(0, -2) if is_index else tokens.slice(0, -1)
	var current = gltf
	for token in parent_tokens:
		if current == null:
			return {"value": "", "isValid": false}
		# Mirrors the TS oracle's naive `current[token]`, which works
		# uniformly for both JS objects AND arrays (a numeric-string key
		# indexes an array exactly like a real index). A GDScript Dictionary
		# has no such dual behavior -- `current.get(token)` only ever works
		# for Dictionaries, so a parent segment that is itself a glTF array
		# index (e.g. the "0" in "/meshes/0/primitives/0/material", stepping
		# into the top-level `meshes` ARRAY) needs an explicit Array-indexing
		# branch or it silently resolves to null here, breaking every ref
		# pointer nested more than one property level deep.
		if current is Array:
			var idx = int(token) if token.is_valid_int() else null
			current = current[idx] if idx != null and idx >= 0 and idx < current.size() else null
		elif current is Dictionary:
			current = current.get(token)
		else:
			current = null
	if current == null:
		return {"value": "", "isValid": false}
	var raw
	if is_index:
		var sub = current.get(prop_token) if current is Dictionary else null
		var last_i := int(last)
		raw = sub[last_i] if sub is Array and last_i >= 0 and last_i < sub.size() else null
	else:
		raw = current.get(prop_token) if current is Dictionary else null
	if is_index and raw != null and (raw is Dictionary or raw is Array):
		return {"value": "/" + "/".join(tokens), "isValid": true}
	if not _is_number(raw):
		return {"value": "", "isValid": true}
	return {"value": "/" + collection + "/" + str(int(floor(raw))), "isValid": true}


static func _resolve_weights_length(gltf, node_index, mesh_index) -> Dictionary:
	if node_index != null:
		var mesh_node_index = _find_mesh_node_index(gltf, node_index)
		var nodes = (gltf if gltf is Dictionary else {}).get("nodes", []) if gltf != null else []
		if not (nodes is Array):
			nodes = []
		var mesh_node = nodes[mesh_node_index] if mesh_node_index != null else null
		var meshes = (gltf if gltf is Dictionary else {}).get("meshes", []) if gltf != null else []
		if not (meshes is Array):
			meshes = []
		var mesh = null
		if mesh_node is Dictionary and _is_number(mesh_node.get("mesh")):
			var mi := int(mesh_node["mesh"])
			mesh = meshes[mi] if mi >= 0 and mi < meshes.size() else null
		if not mesh:
			return {"value": 0, "isValid": false}
		var target_count = _get_mesh_target_count(mesh)
		if mesh_node.get("weights") is Array:
			return {"value": mesh_node["weights"].size(), "isValid": true}
		if mesh.get("weights") is Array:
			return {"value": mesh["weights"].size(), "isValid": true}
		return {"value": target_count, "isValid": true}
	# `/meshes/{}/weights` is not an Object Model pointer for this extension
	# (only `/nodes/{}/weights`, resolved through the node's mesh), so
	# `meshes/{}/weights.length` is invalid.
	return {"value": 0, "isValid": false}


static func _is_number(v) -> bool:
	return typeof(v) == TYPE_FLOAT or typeof(v) == TYPE_INT


# --- glTF 2.1 core Object Model pointers (port of kernel object-model-21.ts) ---

static func parse_gltf_version(text) -> Variant:
	if typeof(text) != TYPE_STRING:
		return null
	var re := RegEx.new()
	re.compile("^(0|[1-9][0-9]{0,8})\\.(0|[1-9][0-9]{0,8})$")
	var m := re.search(text)
	if m == null:
		return null
	return [int(m.get_string(1)), int(m.get_string(2))]


static func core21_active(gltf) -> bool:
	if not (gltf is Dictionary):
		return false
	var asset = gltf.get("asset")
	if not (asset is Dictionary):
		return false
	var mn = parse_gltf_version(asset.get("minVersion"))
	return mn != null and (mn[0] > 2 or (mn[0] == 2 and mn[1] >= 1))


# Returns [major, minor] for the asset-version virtual pointers.
static func asset_capability_version(gltf) -> Array:
	# min(asset.version, 2.1); absent/unparseable/below 2.0 -> 2.0.
	if not (gltf is Dictionary) or not (gltf.get("asset") is Dictionary):
		return [2, 0]
	var v = parse_gltf_version(gltf["asset"].get("version"))
	if v != null and (v[0] > 2 or (v[0] == 2 and v[1] >= 1)):
		return [2, 1]
	return [2, 0]


const _C21_SHAPE_PARAMS := [
	{"group": "box", "prop": "size", "type": "float3", "def": [1.0, 1.0, 1.0]},
	{"group": "capsule", "prop": "height", "type": "float", "def": 1.0},
	{"group": "capsule", "prop": "radiusBottom", "type": "float", "def": 0.5},
	{"group": "capsule", "prop": "radiusTop", "type": "float", "def": 0.5},
	{"group": "cylinder", "prop": "height", "type": "float", "def": 2.0},
	{"group": "cylinder", "prop": "radiusBottom", "type": "float", "def": 0.5},
	{"group": "cylinder", "prop": "radiusTop", "type": "float", "def": 0.5},
	{"group": "plane", "prop": "sizeX", "type": "float", "def": null},
	{"group": "plane", "prop": "sizeZ", "type": "float", "def": null},
	{"group": "sphere", "prop": "radius", "type": "float", "def": 0.5},
]

const _C21_BOUNDING := {
	"translation": {"type": "float3", "def": [0.0, 0.0, 0.0]},
	"rotation": {"type": "float4", "def": [0.0, 0.0, 0.0, 1.0]},
	"scale": {"type": "float3", "def": [1.0, 1.0, 1.0]},
}


static func _c21_is_index(s) -> bool:
	if typeof(s) != TYPE_STRING or s == "":
		return false
	for i in range(s.length()):
		var c: int = s.unicode_at(i)
		if c < 48 or c > 57:
			return false
	return true


# Returns null when `resolved` is not a 2.1 core pointer, else a Dictionary
# {"kind", "type", "readOnly", ...parsed fields}.
static func _c21_parse(resolved: String) -> Variant:
	var t := []
	for tk in resolved.split("/"):
		if tk != "":
			t.append(tk)
	var n: int = t.size()
	if n == 0:
		return null
	var a = t[0]
	var b = t[1] if n > 1 else ""
	var c = t[2] if n > 2 else ""
	var d = t[3] if n > 3 else ""
	if n == 1:
		if a == "externalAssets.length" or a == "files.length" or a == "shapes.length":
			return {"kind": "length", "type": "int", "readOnly": true, "collection": a.substr(0, a.length() - ".length".length())}
		return null
	if n == 2 and _c21_is_index(b) and (a == "externalAssets" or a == "files" or a == "shapes"):
		return {"kind": "ref", "type": "ref", "readOnly": true, "collection": a, "index": int(b)}
	if a == "nodes" and _c21_is_index(b):
		if n == 3 and c == "visible":
			return {"kind": "nodeVisible", "type": "bool", "readOnly": false, "node": int(b)}
		if n == 3 and c == "externalAsset":
			return {"kind": "nodeExternalAsset", "type": "ref", "readOnly": true, "node": int(b)}
		if n == 4 and c == "boundingVolume" and _C21_BOUNDING.has(d):
			return {"kind": "bounding", "type": _C21_BOUNDING[d]["type"], "readOnly": false, "node": int(b), "prop": d}
		return null
	if a == "materials" and _c21_is_index(b) and n == 3 and c == "emissiveStrength":
		return {"kind": "emissiveStrength", "type": "float", "readOnly": false, "material": int(b)}
	if a == "externalAssets" and _c21_is_index(b) and n == 3 and c == "file":
		return {"kind": "externalAssetFile", "type": "ref", "readOnly": true, "index": int(b)}
	if a == "shapes" and _c21_is_index(b) and n == 4:
		for p in _C21_SHAPE_PARAMS:
			if p["group"] == c and p["prop"] == d:
				return {"kind": "shape", "type": p["type"], "readOnly": false, "shape": int(b), "param": p}
	return null


static func core21_pointer_info(resolved: String) -> Variant:
	var p = _c21_parse(resolved)
	if p == null:
		return null
	return {"type": p["type"], "readOnly": p["readOnly"]}


static func _c21_num_array(v, n: int) -> bool:
	if not (v is Array) or v.size() != n:
		return false
	for x in v:
		if not (_is_number(x) and not is_nan(x) and not is_inf(x)):
			return false
	return true


static func _c21_elem(gltf, key: String, index: int):
	var arr = gltf.get(key)
	if arr is Array and index >= 0 and index < arr.size() and arr[index] is Dictionary:
		return arr[index]
	return null


# Returns null when `resolved` is not a 2.1 core pointer; otherwise
# {"type","readOnly","value","isValid"}.
static func resolve_core21_pointer(gltf, resolved: String) -> Variant:
	var p = _c21_parse(resolved)
	if p == null:
		return null
	var typ: String = p["type"]
	var ro: bool = p["readOnly"]
	var bad := {"type": typ, "readOnly": ro, "value": null, "isValid": false}
	# only the promoted core properties are gated on minVersion >= 2.1
	if (p["kind"] == "nodeVisible" or p["kind"] == "emissiveStrength") and not core21_active(gltf):
		return bad
	var ok := func(v): return {"type": typ, "readOnly": ro, "value": v, "isValid": true}
	match p["kind"]:
		"nodeVisible":
			var node = _c21_elem(gltf, "nodes", p["node"])
			if node == null:
				return bad
			var vis = node.get("visible")
			return ok.call(vis if typeof(vis) == TYPE_BOOL else true)
		"emissiveStrength":
			var mat = _c21_elem(gltf, "materials", p["material"])
			if mat == null:
				return bad
			var es = mat.get("emissiveStrength")
			return ok.call(float(es) if _is_number(es) else 1.0)
		"bounding":
			var bnode = _c21_elem(gltf, "nodes", p["node"])
			var bv = bnode.get("boundingVolume") if bnode != null else null
			if not (bv is Dictionary):
				return bad
			var spec = _C21_BOUNDING[p["prop"]]
			var raw = bv.get(p["prop"])
			return ok.call(raw if _c21_num_array(raw, spec["def"].size()) else spec["def"].duplicate())
		"shape":
			var shape = _c21_elem(gltf, "shapes", p["shape"])
			var prm = p["param"]
			if shape == null or shape.get("type") != prm["group"]:
				return bad
			var grp = shape.get(prm["group"])
			var raw2 = grp.get(prm["prop"]) if grp is Dictionary else null
			if prm["type"] == "float3":
				return ok.call(raw2 if _c21_num_array(raw2, 3) else prm["def"].duplicate())
			if _is_number(raw2):
				return ok.call(float(raw2))
			if prm["def"] == null:
				return bad
			return ok.call(prm["def"])
		"length":
			var arr = gltf.get(p["collection"])
			# absent array: invalid, same as the generic `/x.length` path
			if not (arr is Array):
				return bad
			return ok.call(arr.size())
		"ref":
			var el = _c21_elem(gltf, p["collection"], p["index"])
			if el == null:
				return bad
			return ok.call("/%s/%d" % [p["collection"], p["index"]])
		"externalAssetFile":
			var ea = _c21_elem(gltf, "externalAssets", p["index"])
			if ea == null:
				return bad
			var f = ea.get("file")
			if not (_is_number(f)) or floor(f) != f or _c21_elem(gltf, "files", int(f)) == null:
				return bad
			return ok.call("/files/%d" % int(f))
		"nodeExternalAsset":
			var nd = _c21_elem(gltf, "nodes", p["node"])
			if nd == null:
				return bad
			var xa = nd.get("externalAsset")
			if _is_number(xa) and floor(xa) == xa:
				return ok.call("/externalAssets/%d" % int(xa))
			return ok.call("")
	return bad


static func _resolve_pointer_value(gltf, resolved: String) -> Dictionary:
	# glTF 2.1 core Object Model pointers (gated on asset.minVersion >= 2.1).
	var core21 = resolve_core21_pointer(gltf, resolved)
	if core21 != null:
		return {"value": core21["value"], "isValid": core21["isValid"]}
	var tokens := []
	for t in resolved.split("/"):
		if t != "":
			tokens.append(_decode_token(t))
	var current = gltf
	var node_index = null
	var mesh_index = null
	var nodes_top = (gltf.get("nodes") if gltf is Dictionary else null)
	var meshes_top = (gltf.get("meshes") if gltf is Dictionary else null)
	for i in range(tokens.size()):
		var token = tokens[i]
		if current == null:
			# ObjectModel.adoc: `*.length` of an array that is not defined is 0,
			# including the array of an extension object the asset lacks.
			if token.ends_with(".length") and i >= 2 and tokens[i - 2] == "extensions" and i == tokens.size() - 1:
				return {"value": 0, "isValid": true}
			return {"value": null, "isValid": false}
		if token.ends_with(".length"):
			var base = token.substr(0, token.length() - ".length".length())
			if base == "weights":
				return _resolve_weights_length(gltf, node_index, mesh_index)
			if not (current is Dictionary):
				return {"value": 0, "isValid": false}
			if not current.has(base) or current[base] == null:
				return {"value": 0, "isValid": true}
			var next_ = current[base]
			var is_arr = next_ is Array
			return {"value": next_.size() if is_arr else 0, "isValid": is_arr}
		if (token == "matrix" or token == "globalMatrix") and node_index != null:
			if token == "matrix":
				return {"value": _compute_local_matrix(nodes_top[node_index] if nodes_top != null else null), "isValid": true}
			return {"value": _compute_global_matrix(gltf, node_index, {}), "isValid": true}
		if token == "[]":
			return {"value": null, "isValid": false}

		# ObjectModel.adoc: a node with a static `matrix` has translation = last
		# column of the matrix; rotation and scale are undefined.
		if node_index != null and nodes_top != null and is_same(current, nodes_top[node_index]) and _has_static_matrix(current) \
				and (token == "translation" or token == "rotation" or token == "scale"):
			if token == "translation":
				return {"value": [float(current["matrix"][12]), float(current["matrix"][13]), float(current["matrix"][14])], "isValid": true}
			return {"value": null, "isValid": false}

		if node_index != null and nodes_top != null and is_same(current, nodes_top[node_index]) and (not (current is Dictionary) or not current.has(token)):
			if token == "translation":
				return {"value": [0.0, 0.0, 0.0], "isValid": true}
			if token == "rotation":
				return {"value": [0.0, 0.0, 0.0, 1.0], "isValid": true}
			if token == "scale":
				return {"value": [1.0, 1.0, 1.0], "isValid": true}

		var weights_handled = false
		if token == "weights":
			var next_token = tokens[i + 1] if i + 1 < tokens.size() else null
			var has_index = next_token != null and next_token.is_valid_int()
			if not has_index:
				return {"value": null, "isValid": false}
			if node_index != null:
				var mesh_node_index = _find_mesh_node_index(gltf, node_index)
				var mesh_node = nodes_top[mesh_node_index] if mesh_node_index != null else null
				var mesh = null
				if mesh_node is Dictionary and _is_number(mesh_node.get("mesh")):
					var mi := int(mesh_node["mesh"])
					mesh = meshes_top[mi] if meshes_top != null and mi >= 0 and mi < meshes_top.size() else null
				if not mesh:
					return {"value": null, "isValid": false}
				var target_count = _get_mesh_target_count(mesh)
				if mesh_node.get("weights") is Array:
					current = mesh_node["weights"]
					weights_handled = true
				elif mesh.get("weights") is Array:
					current = mesh["weights"]
					weights_handled = true
				elif target_count > 0:
					var arr := []
					for _k in range(target_count):
						arr.append(0.5)
					current = arr
					weights_handled = true
				else:
					return {"value": null, "isValid": false}
			elif mesh_index != null:
				# `/meshes/{}/weights/N` is not a pointer of this extension: invalid.
				return {"value": null, "isValid": false}

		if not weights_handled:
			if token.is_valid_int() and current is Array:
				var index := int(token)
				if index < 0 or index >= current.size():
					return {"value": null, "isValid": false}
				var next_v = current[index]
				if next_v != null:
					if nodes_top != null and index >= 0 and index < nodes_top.size() and is_same(next_v, nodes_top[index]):
						node_index = index
					if meshes_top != null and index >= 0 and index < meshes_top.size() and is_same(next_v, meshes_top[index]):
						mesh_index = index
				current = next_v
			else:
				current = current.get(token) if current is Dictionary else null
	return {"value": current, "isValid": current != null}


static func _set_pointer_value(gltf, resolved: String, value) -> bool:
	var tokens := []
	for t in resolved.split("/"):
		if t != "":
			tokens.append(_decode_token(t))
	var current = gltf
	var parent = null
	var parent_key = null
	var node_index = null
	var mesh_index = null
	var nodes_top = (gltf.get("nodes") if gltf is Dictionary else null)
	var meshes_top = (gltf.get("meshes") if gltf is Dictionary else null)
	for i in range(tokens.size()):
		var token = tokens[i]
		var is_last = i == tokens.size() - 1
		if token.ends_with(".length") or token == "globalMatrix":
			return false
		if token == "matrix" and is_last and node_index != null:
			gltf["nodes"][node_index]["matrix"] = value
			return true
		# Static-matrix node: translation writes the matrix's last column,
		# rotation / scale are undefined pointers (ObjectModel.adoc).
		if is_last and node_index != null and nodes_top != null and is_same(current, nodes_top[node_index]) and _has_static_matrix(current) \
				and (token == "translation" or token == "rotation" or token == "scale"):
			if token != "translation" or not (value is Array) or value.size() != 3:
				return false
			var nxt := []
			for x in current["matrix"]:
				nxt.append(float(x))
			nxt[12] = value[0]
			nxt[13] = value[1]
			nxt[14] = value[2]
			current["matrix"] = nxt
			return true
		var next_token = tokens[i + 1] if i + 1 < tokens.size() else null
		var next_is_index = next_token != null and next_token.is_valid_int()

		if token == "weights":
			if not next_is_index:
				return false
			if node_index != null:
				var mesh_node_index = _find_mesh_node_index(gltf, node_index)
				var mesh_node = nodes_top[mesh_node_index] if mesh_node_index != null else null
				var mesh = null
				if mesh_node is Dictionary and _is_number(mesh_node.get("mesh")):
					var mi := int(mesh_node["mesh"])
					mesh = meshes_top[mi] if meshes_top != null and mi >= 0 and mi < meshes_top.size() else null
				if not mesh:
					return false
				var target_count = _get_mesh_target_count(mesh)
				if target_count == 0:
					return false
				if not (mesh_node.get("weights") is Array):
					if mesh.get("weights") is Array:
						mesh_node["weights"] = mesh["weights"].duplicate()
					else:
						var filler := []
						for _k in range(target_count):
							filler.append(0.5)
						mesh_node["weights"] = filler
				var next_weights := []
				for k in range(target_count):
					var item = mesh_node["weights"][k] if k < mesh_node["weights"].size() else null
					var num = item if _is_number(item) else null
					next_weights.append(float(num) if num != null and not is_nan(num) and not is_inf(num) else 0.0)
				mesh_node["weights"] = next_weights
				current = mesh_node["weights"]
			elif mesh_index != null:
				var mesh2 = meshes_top[mesh_index] if meshes_top != null and mesh_index >= 0 and mesh_index < meshes_top.size() else null
				if not mesh2:
					return false
				var target_count2 = _get_mesh_target_count(mesh2)
				if target_count2 == 0:
					return false
				if not (mesh2.get("weights") is Array):
					var filler2 := []
					for _k in range(target_count2):
						filler2.append(0.5)
					mesh2["weights"] = filler2
				var next_weights2 := []
				for k in range(target_count2):
					var item2 = mesh2["weights"][k] if k < mesh2["weights"].size() else null
					var num2 = item2 if _is_number(item2) else null
					next_weights2.append(float(num2) if num2 != null and not is_nan(num2) and not is_inf(num2) else 0.0)
				mesh2["weights"] = next_weights2
				current = mesh2["weights"]
			else:
				return false
		else:
			if token.is_valid_int():
				var index := int(token)
				if not (current is Array):
					var next_ = []
					if parent != null and parent_key != null:
						parent[parent_key] = next_
					current = next_
				if is_last:
					while current.size() <= index:
						current.append(null)
					current[index] = value
				else:
					while current.size() <= index:
						current.append(null)
					if current[index] == null:
						current[index] = {}
					parent = current
					parent_key = index
					current = current[index]
					if nodes_top != null and index >= 0 and index < nodes_top.size() and is_same(current, nodes_top[index]):
						node_index = index
					if meshes_top != null and index >= 0 and index < meshes_top.size() and is_same(current, meshes_top[index]):
						mesh_index = index
			else:
				if not (current is Dictionary):
					var next_d = {}
					if parent != null and parent_key != null:
						parent[parent_key] = next_d
					current = next_d
				if is_last:
					current[token] = value
				else:
					if current.get(token) == null:
						current[token] = [] if next_is_index else {}
					parent = current
					parent_key = token
					current = current[token]
	return true


# JS-like Number-to-String conversion for an int-kind pointer template
# param's substituted value. NOT plain `str(v)`: an int-typed value that
# happens to arrive as a whole-number FLOAT (e.g. `0.0`) stringifies with a
# trailing ".0" (`str(0.0) == "0.0"`), which then fails every downstream
# digit-only pointer-token check in this file and silently breaks the whole
# pointer resolution -- the exact same failure mode the Lua backend's
# pointer.lua documents needing `string.format("%.0f", v)` for (there: Lua's
# forced-float-literal numeral convention triggers it; here: GDScript's
# JSON.parse_string always yielding float can independently produce a bare
# float wherever a value happens to flow through one before reaching a
# pointer call). JS's `String(0.0) === "0"` has no such footgun (JS has only
# one numeric type), which is why the TS oracle this mirrors gets away with a
# plain `String(v)`.
static func _js_like_str(v) -> String:
	if typeof(v) == TYPE_BOOL:
		return "true" if v else "false"
	if typeof(v) == TYPE_FLOAT:
		if is_nan(v):
			return "NaN"
		if v == INF:
			return "Infinity"
		if v == -INF:
			return "-Infinity"
		if v == floor(v) and abs(v) < 1e16:
			return str(int(v))
		return String.num(v, -1)
	return str(v)


# Substitutes evaluated template parameters into a "/nodes/[nodeIndex]/mesh"
# -style pointer template. Returns null on failure.
static func _build_effective_pointer(pointer: String, args: Dictionary):
	var out := []
	for segment in pointer.split("/"):
		if segment.begins_with("[") and segment.ends_with("]") and segment.length() > 2:
			var key = _decode_token(segment.substr(1, segment.length() - 2))
			var v = args.get(key, 0)
			out.append(_js_like_str(v) if v != null else "0")
			continue
		if segment.begins_with("{") and segment.ends_with("}") and segment.length() > 2:
			var key2 = _decode_token(segment.substr(1, segment.length() - 2))
			var raw = args.get(key2)
			var ref = "" if raw == null else str(raw)
			if ref == "":
				return null
			if ref.begins_with("delay:") or ref.begins_with("event:"):
				out.append(ref)
				continue
			var slash = ref.rfind("/")
			if slash < 0:
				return null
			var prefix = ref.substr(0, slash)
			var idx = ref.substr(slash + 1)
			if "/".join(out) != prefix or not (idx.is_valid_int() and not idx.begins_with("-")):
				return null
			out.append(idx)
			continue
		out.append(segment)
	return "/".join(out)


static func _extract_pointer_params(pointer: String) -> Array:
	var params := []
	for segment in pointer.split("/"):
		if segment.begins_with("[") and segment.ends_with("]") and segment.length() > 2:
			params.append({"name": _decode_token(segment.substr(1, segment.length() - 2)), "kind": "int"})
		elif segment.begins_with("{") and segment.ends_with("}") and segment.length() > 2:
			params.append({"name": _decode_token(segment.substr(1, segment.length() - 2)), "kind": "ref"})
	return params


const _VALUE_TYPE_LENGTHS := {"float2": 2, "float3": 3, "float4": 4, "float2x2": 4, "float3x3": 9, "float4x4": 16}


static func _value_matches_type(value, t: String) -> bool:
	if t == "bool":
		return typeof(value) == TYPE_BOOL
	if t == "int":
		return _is_number(value) and not is_nan(value) and not is_inf(value) and floor(value) == value
	if t == "float":
		return _is_number(value) and not is_nan(value) and not is_inf(value)
	if _VALUE_TYPE_LENGTHS.has(t):
		var expected = _VALUE_TYPE_LENGTHS[t]
		if not (value is Array) or value.size() != expected:
			return false
		for v in value:
			if not (_is_number(v) and not is_nan(v) and not is_inf(v)):
				return false
		return true
	return false


# Mirrors kernel value.ts defaultValue(): float types are all-NaN (spec
# "Custom Variable Types"), matrices are NOT identity.
static func _default_raw(t: String):
	match t:
		"bool": return false
		"int": return 0
		"float": return NAN
		"float2": return [NAN, NAN]
		"float3": return [NAN, NAN, NAN]
		"float4": return [NAN, NAN, NAN, NAN]
		"float2x2": return _nan_array(4)
		"float3x3": return _nan_array(9)
		"float4x4": return _nan_array(16)
		"ref": return ""
	return null


static func _nan_array(n: int) -> Array:
	var out := []
	for _i in range(n):
		out.append(NAN)
	return out


# --- pointer/set + pointer/interpolate target validation (mirrors
# kernel/src/pointer-write.ts; spec pointer/set step 4) ---

static func is_read_only_pointer(resolved: String) -> bool:
	if resolved.contains("/extensions/KHR_interactivity/"):
		return true
	var c21info = core21_pointer_info(resolved)
	if c21info != null and c21info["readOnly"]:
		return true
	var toks := []
	for tk in resolved.split("/"):
		if tk != "":
			toks.append(tk)
	var last: String = toks[toks.size() - 1] if toks.size() > 0 else ""
	return last.ends_with(".length") or last == "globalMatrix"


static func property_accepts_signature(current, sig: String) -> bool:
	if typeof(current) == TYPE_BOOL:
		return sig == "bool"
	if _is_number(current):
		return sig == "int" or sig == "float"
	if current is Array:
		match current.size():
			2: return sig == "float2"
			3: return sig == "float3"
			4: return sig == "float4" or sig == "float2x2"
			9: return sig == "float3x3"
			16: return sig == "float4x4"
		return false
	return false


const _OPTIONAL_PARENT_TOKENS := ["pbrMetallicRoughness", "weights", "translation", "rotation", "scale", "extras"]


static func can_write_pointer(gltf, resolved: String, sig: String, check_table: bool = false, om_ext = null) -> bool:
	if is_read_only_pointer(resolved):
		return false
	var c21 = core21_pointer_info(resolved)
	if c21 != null:
		return _resolve_pointer_value(gltf, resolved)["isValid"] and c21["type"] == sig
	# Object Model table: matched template, address existing array elements,
	# rw access and exactly the configured type (extras left to the generic
	# walk). check_table mirrors the TS `gltf` argument.
	if check_table and not is_extras_pointer(resolved):
		var entry = resolve_object_model_entry(gltf, resolved, om_ext)
		if entry == null or entry["access"] != "rw" or entry["type"] != sig:
			return false
	# ObjectModel.adoc: with a static `matrix`, a node's rotation and scale pointers are undefined.
	var trs_re := RegEx.create_from_string("^/nodes/(\\d+)/(rotation|scale)$")
	var trs_m := trs_re.search(resolved)
	if trs_m != null and gltf is Dictionary and gltf.get("nodes") is Array:
		var trs_nodes: Array = gltf["nodes"]
		var trs_i := int(trs_m.get_string(1))
		if trs_i < trs_nodes.size() and _has_static_matrix(trs_nodes[trs_i]):
			return false
	var raw := []
	for tk in resolved.split("/"):
		if tk != "":
			raw.append(tk)
	for k in range(1, raw.size()):
		var prefix := "/" + "/".join(raw.slice(0, k))
		var optional: bool = _OPTIONAL_PARENT_TOKENS.has(raw[k - 1]) or raw[k - 1] == "extensions" or (k >= 2 and raw[k - 2] == "extensions")
		if not _resolve_pointer_value(gltf, prefix)["isValid"] and not optional:
			return false
	var current = _resolve_pointer_value(gltf, resolved)
	if current["isValid"] and not property_accepts_signature(current["value"], sig):
		return false
	return true


# Extensions this runtime implements; used by the asset/extensions/{name}/
# enabled capability pointer (KHR_interactivity §4.2.1).
const _SUPPORTED_EXTENSIONS := {
	"KHR_interactivity": true, "KHR_node_visibility": true, "KHR_node_selectability": true,
	"KHR_node_hoverability": true, "KHR_animation_pointer": true, "KHR_lights_punctual": true,
}

# Runtime limits reported through /extensions/KHR_interactivity/limits/* (§4.2.2).
const _RUNTIME_LIMITS := {
	"maxActiveAnimations": 32, "maxActiveDelays": 64,
	"maxActivePropertyInterpolations": 64, "maxActiveVariableInterpolations": 64,
}

const _ANIM_PROPS := {"isPlaying": true, "minTime": true, "maxTime": true, "playhead": true, "virtualPlayhead": true}


# Mirrors kernel/src/active-camera.ts readActiveCameraPointer. Returns null when
# `resolved` is not an activeCamera pointer.
static func _read_active_camera_pointer(host: Dictionary, resolved: String):
	var prefix := "/extensions/KHR_interactivity/activeCamera/"
	if not resolved.begins_with(prefix):
		return null
	var path := resolved.substr(prefix.length())
	if path == "position":
		var pos = host.get("activeCameraPosition")
		return {"type": "float3", "value": (pos.duplicate() if pos else [NAN, NAN, NAN])}
	if path == "rotation":
		var rot = host.get("activeCameraRotation")
		return {"type": "float4", "value": (rot.duplicate() if rot else [NAN, NAN, NAN, NAN])}
	var parts := path.split("/")
	if parts.size() != 2 or (parts[0] != "perspective" and parts[0] != "orthographic"):
		return null
	var allowed := ["aspectRatio", "yfov", "znear", "zfar"] if parts[0] == "perspective" else ["xmag", "ymag", "znear", "zfar"]
	if not allowed.has(parts[1]):
		return null
	var proj = host.get("activeCameraProjection")
	if not (proj is Dictionary) or proj.get("type") != parts[0]:
		return {"type": "float", "value": NAN}
	return {"type": "float", "value": float(proj[parts[1]])}


static func _resolve_virtual_pointer(host: Dictionary, resolved: String, t: String):
	var cam = _read_active_camera_pointer(host, resolved)
	if cam != null:
		# Always valid (NaN components when no camera / other projection kind).
		if t != cam["type"]:
			return {"value": _default_raw(t), "isValid": false}
		return {"value": cam["value"], "isValid": true}
	if resolved == "/extensions/KHR_interactivity/asset/majorVersion" or resolved == "/extensions/KHR_interactivity/asset/minorVersion":
		if t != "int":
			return {"value": _default_raw(t), "isValid": false}
		var ver := asset_capability_version(host.get("gltf"))
		return {"value": ver[0] if resolved.ends_with("majorVersion") else ver[1], "isValid": true}

	var ext_re := RegEx.new()
	ext_re.compile("^/extensions/KHR_interactivity/asset/extensions/([^/]+)/enabled$")
	var m := ext_re.search(resolved)
	if m:
		if t != "bool":
			return {"value": _default_raw(t), "isValid": false}
		var name = m.get_string(1)
		var gltf_doc = host.get("gltf")
		var used = (gltf_doc.get("extensionsUsed") if gltf_doc is Dictionary else null)
		var is_used = used is Array and used.has(name)
		var enabled = _SUPPORTED_EXTENSIONS.has(name) and (name == "KHR_interactivity" or is_used)
		# Spec "Asset Capabilities": the virtual object only exists for
		# used+supported extensions; otherwise the pointer does not resolve.
		if not enabled:
			return {"value": _default_raw(t), "isValid": false}
		return {"value": true, "isValid": true}

	var limit_re := RegEx.new()
	limit_re.compile("^/extensions/KHR_interactivity/limits/([^/]+)$")
	var lm := limit_re.search(resolved)
	if lm:
		var limit = _RUNTIME_LIMITS.get(lm.get_string(1))
		if limit == null or t != "int":
			return {"value": _default_raw(t), "isValid": false}
		return {"value": limit, "isValid": true}

	var anim_re := RegEx.new()
	anim_re.compile("^/animations/(\\d+)/extensions/KHR_interactivity/(.+)$")
	var am := anim_re.search(resolved)
	if am and _ANIM_PROPS.has(am.get_string(2)):
		var index := int(am.get_string(1))
		var prop = am.get_string(2)
		var gltf_doc2 = host.get("gltf")
		var animations = (gltf_doc2.get("animations") if gltf_doc2 is Dictionary else null)
		if not (animations is Array):
			animations = []
		var animation = animations[index] if index >= 0 and index < animations.size() else null
		if not animation:
			return {"value": _default_raw(t), "isValid": false}
		if prop == "isPlaying":
			if t != "bool":
				return {"value": _default_raw(t), "isValid": false}
			return {"value": host["isAnimationPlaying"].call(index), "isValid": true}
		if t != "float":
			return {"value": _default_raw(t), "isValid": false}
		if prop == "minTime" or prop == "maxTime":
			var range_res = AnimMod.get_animation_time_range({"gltf": host.get("gltf")}, index)
			var min_v = range_res[0]
			var max_v = range_res[1]
			return {"value": min_v if prop == "minTime" else max_v, "isValid": true}
		var state = host["getAnimationPlayhead"].call(index)
		return {"value": state["playhead"] if prop == "playhead" else state["virtualPlayhead"], "isValid": true}
	return null


static func ptr_get(host: Dictionary, pointer: String, args: Dictionary, t: String) -> Dictionary:
	if not host.get("gltf"):
		return {"value": _default_raw(t), "isValid": false}
	var params = _extract_pointer_params(pointer)
	for p in params:
		if p["kind"] == "int":
			var raw = args.get(p["name"])
			var num = raw if _is_number(raw) else null
			if num == null or is_nan(num) or is_inf(num) or num < 0:
				return {"value": _default_raw(t), "isValid": false}
	# Runtime reference validation pointers resolve against runtime state, not
	# the glTF asset (KHR_interactivity Delay/Event References).
	var delay_re := RegEx.new()
	delay_re.compile("^/extensions/KHR_interactivity/delays/\\{[^}]+\\}$")
	if delay_re.search(pointer):
		var ref = str(args.values()[0]) if args.size() > 0 else ""
		if t == "ref" and host["isDelayActive"].call(ref):
			return {"value": ref, "isValid": true}
		return {"value": _default_raw(t), "isValid": false}
	var event_re := RegEx.new()
	event_re.compile("^/extensions/KHR_interactivity/events/\\{[^}]+\\}$")
	if event_re.search(pointer):
		var ref2 = str(args.values()[0]) if args.size() > 0 else ""
		if t == "ref" and ref2.begins_with("event:"):
			return {"value": ref2, "isValid": true}
		return {"value": _default_raw(t), "isValid": false}
	var resolved = _build_effective_pointer(pointer, args)
	if resolved == null:
		return {"value": _default_raw(t), "isValid": false}
	var virtual = _resolve_virtual_pointer(host, resolved, t)
	if virtual != null:
		return virtual
	var core21 = resolve_core21_pointer(host.get("gltf"), resolved)
	if core21 != null:
		if not core21["isValid"] or core21["type"] != t:
			return {"value": _default_raw(t), "isValid": false}
		return {"value": core21["value"], "isValid": true}
	var gate = gate_object_model_get(host.get("gltf"), resolved, t, host.get("objectModelExtensions"))
	if gate == null:
		return {"value": _default_raw(t), "isValid": false}
	if t == "ref":
		if (gate is String) and gate == "extras":
			return _resolve_pointer_ref(host.get("gltf"), resolved)
		return resolve_om_ref(host.get("gltf"), resolved)
	var result = _resolve_pointer_value(host.get("gltf"), resolved)
	if not result["isValid"] or not _value_matches_type(result["value"], t):
		return {"value": _default_raw(t), "isValid": false}
	return {"value": result["value"], "isValid": true}


static func ptr_set(host: Dictionary, pointer: String, args: Dictionary, t: String, value) -> bool:
	if not host.get("gltf"):
		return false
	if not _value_matches_type(value, t):
		return false
	var params = _extract_pointer_params(pointer)
	for p in params:
		if p["kind"] == "int":
			var raw = args.get(p["name"])
			var num = raw if _is_number(raw) else null
			if num == null or is_nan(num) or is_inf(num) or num < 0:
				return false
		else:
			var s = args.get(p["name"])
			if not s:
				return false
	var resolved = _build_effective_pointer(pointer, args)
	if resolved == null:
		return false
	# Spec pointer/set step 4 (kernel pointer-write.ts canWritePointer).
	if not can_write_pointer(host["gltf"], resolved, t, true, host.get("objectModelExtensions")):
		return false
	var ok = _set_pointer_value(host["gltf"], resolved, value)
	if ok:
		# Spec pointer/set step 5: kill any in-flight pointer/interpolate
		# targeting this same fully-resolved pointer string -- the same one
		# ptr_interp_prepare keys its scheduler table entries on -- so its
		# done flow never fires. Not called on a failed/rejected set, or by
		# write_pointer_raw (the scheduler's OWN interpolation-tick writes,
		# which must never self-kill).
		if host.get("killPointerInterp"):
			host["killPointerInterp"].call(resolved)
		if host.get("onPointerSet"):
			host["onPointerSet"].call(resolved, value)
	return ok


# Writes an already-resolved (no template substitution needed) pointer path
# straight into the document -- used by the scheduler's setPointer effect.
static func write_pointer_raw(gltf, resolved_pointer: String, value) -> bool:
	return _set_pointer_value(gltf, resolved_pointer, value)


# Resolves + validates a pointer/interpolate target exactly like
# interpreter.ts's handlePointerInterpolate. Returns null on failure.
static func ptr_interp_prepare(host: Dictionary, pointer: String, args: Dictionary, t: String):
	if not host.get("gltf"):
		return null
	var params = _extract_pointer_params(pointer)
	for p in params:
		if p["kind"] == "int":
			var raw = args.get(p["name"])
			var num = raw if _is_number(raw) else null
			if num == null or is_nan(num) or is_inf(num) or num < 0:
				return null
		else:
			var s = args.get(p["name"])
			if not s:
				return null
	var resolved = _build_effective_pointer(pointer, args)
	if resolved == null:
		return null
	var result = _resolve_pointer_value(host.get("gltf"), resolved)
	if not result["isValid"] or not _value_matches_type(result["value"], t) or is_read_only_pointer(resolved) \
			or not can_write_pointer(host["gltf"], resolved, t, true, host.get("objectModelExtensions")):
		return null
	var value = result["value"]
	var start_value := []
	if value is Array:
		for x in value:
			start_value.append(float(x))
	else:
		start_value.append(float(value))
	return {"resolved": resolved, "startValue": start_value}
