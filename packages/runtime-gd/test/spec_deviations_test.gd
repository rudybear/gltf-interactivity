# ObjectModel.adoc deviations found by the gltf-cts suite, against src/gd/pointer.gd:
# `*.length` of absent arrays, static-matrix nodes, escaped template parameter
# ids. Run headless:
#   godot --headless --path packages/runtime-gd/src/gd --script <this file>
# Prints "ok"/"FAIL" per check and "RESULT pass=N fail=M"; driven from vitest by
# spec-deviations.test.ts.
extends SceneTree

const Pointer = preload("res://pointer.gd")

var _pass := 0
var _fail := 0


func _check(label: String, cond: bool) -> void:
	if cond:
		_pass += 1
		print("ok   ", label)
	else:
		_fail += 1
		print("FAIL ", label)


func _host(gltf: Dictionary) -> Dictionary:
	return {"gltf": gltf}


func _init() -> void:
	var m := [1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 3.0, 4.0, 5.0, 1.0]

	# 3. `*.length` of an absent array is valid and 0.
	var h := _host({"nodes": [{"children": [1]}, {}]})
	for p in ["/skins.length", "/animations.length", "/cameras.length", "/materials.length", "/meshes.length", "/scenes.length", "/nodes/1/children.length"]:
		var r := Pointer.ptr_get(h, p, {}, "int")
		_check(p + " is valid and 0", r["isValid"] == true and int(r["value"]) == 0)
	var n := Pointer.ptr_get(h, "/nodes.length", {}, "int")
	_check("/nodes.length present", n["isValid"] == true and int(n["value"]) == 2)
	_check("/nodes/9/children.length invalid", Pointer.ptr_get(h, "/nodes/9/children.length", {}, "int")["isValid"] == false)

	# 4. matrix-only node.
	var hm := _host({"nodes": [{"matrix": m.duplicate()}]})
	var t := Pointer.ptr_get(hm, "/nodes/0/translation", {}, "float3")
	_check("matrix-only translation", t["isValid"] == true and t["value"] == [3.0, 4.0, 5.0])
	_check("matrix-only rotation undefined", Pointer.ptr_get(hm, "/nodes/0/rotation", {}, "float4")["isValid"] == false)
	_check("matrix-only scale undefined", Pointer.ptr_get(hm, "/nodes/0/scale", {}, "float3")["isValid"] == false)
	_check("set translation ok", Pointer.ptr_set(hm, "/nodes/0/translation", {}, "float3", [7.0, 8.0, 9.0]) == true)
	_check("set rotation refused", Pointer.ptr_set(hm, "/nodes/0/rotation", {}, "float4", [0.0, 0.0, 0.0, 1.0]) == false)
	_check("translation reads back", Pointer.ptr_get(hm, "/nodes/0/translation", {}, "float3")["value"] == [7.0, 8.0, 9.0])
	var hp := _host({"nodes": [{}]})
	_check("plain node default", Pointer.ptr_get(hp, "/nodes/0/translation", {}, "float3")["value"] == [0.0, 0.0, 0.0])

	# 5. escaped template parameter ids.
	var he := _host({"nodes": [{}, {"translation": [1.0, 2.0, 3.0]}]})
	var a := Pointer.ptr_get(he, "/nodes/[my~1index]/translation", {"my/index": 1.0}, "float3")
	_check("[my~1index]", a["isValid"] == true and a["value"] == [1.0, 2.0, 3.0])
	var b := Pointer.ptr_get(he, "/nodes/[a~0b]/translation", {"a~b": 1.0}, "float3")
	_check("[a~0b]", b["isValid"] == true and b["value"] == [1.0, 2.0, 3.0])

	print("RESULT pass=%d fail=%d" % [_pass, _fail])
	quit(1 if _fail > 0 else 0)
