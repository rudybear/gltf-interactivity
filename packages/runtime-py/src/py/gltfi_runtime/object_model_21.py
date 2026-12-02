# glTF 2.1 Object Model additions: line-for-line port of
# packages/kernel/src/object-model-21.ts. Every pointer here resolves ONLY when
# asset.minVersion >= 2.1 (forward-compat gating). See that file for the rules.
import math
import re

_VERSION_RE = re.compile(r"^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$")
_INDEX_RE = re.compile(r"^\d+$")


def parse_gltf_version(text):
    if not isinstance(text, str):
        return None
    m = _VERSION_RE.match(text)
    return (int(m.group(1)), int(m.group(2))) if m else None


def core21_active(gltf) -> bool:
    if not isinstance(gltf, dict):
        return False
    asset = gltf.get("asset")
    mn = parse_gltf_version(asset.get("minVersion") if isinstance(asset, dict) else None)
    return mn is not None and (mn[0] > 2 or (mn[0] == 2 and mn[1] >= 1))


def asset_capability_version(gltf):
    # min(asset.version, 2.1); absent/unparseable/below 2.0 -> 2.0.
    asset = gltf.get("asset") if isinstance(gltf, dict) else None
    v = parse_gltf_version(asset.get("version") if isinstance(asset, dict) else None)
    return (2, 1) if v is not None and (v[0] > 2 or (v[0] == 2 and v[1] >= 1)) else (2, 0)


# (group, prop, type, default); default None = no default
_SHAPE_PARAMS = [
    ("box", "size", "float3", [1, 1, 1]),
    ("capsule", "height", "float", 1),
    ("capsule", "radiusBottom", "float", 0.5),
    ("capsule", "radiusTop", "float", 0.5),
    ("cylinder", "height", "float", 2),
    ("cylinder", "radiusBottom", "float", 0.5),
    ("cylinder", "radiusTop", "float", 0.5),
    ("plane", "sizeX", "float", None),
    ("plane", "sizeZ", "float", None),
    ("sphere", "radius", "float", 0.5),
]

_BOUNDING = {
    "translation": ("float3", [0, 0, 0]),
    "rotation": ("float4", [0, 0, 0, 1]),
    "scale": ("float3", [1, 1, 1]),
}


def _parse(resolved: str):
    t = [x for x in resolved.split("/") if x]
    n = len(t)
    a = t[0] if n > 0 else None
    b = t[1] if n > 1 else None
    c = t[2] if n > 2 else None
    d = t[3] if n > 3 else None
    if n == 1:
        if a in ("externalAssets.length", "files.length", "shapes.length"):
            return ("length", a[: -len(".length")])
        return None
    if n == 2 and _INDEX_RE.match(b) and a in ("externalAssets", "files", "shapes"):
        return ("ref", a, int(b))
    if a == "nodes" and b is not None and _INDEX_RE.match(b):
        if n == 3 and c == "visible":
            return ("nodeVisible", int(b))
        if n == 3 and c == "externalAsset":
            return ("nodeExternalAsset", int(b))
        if n == 4 and c == "boundingVolume" and d in _BOUNDING:
            return ("bounding", int(b), d)
        return None
    if a == "materials" and b is not None and _INDEX_RE.match(b) and n == 3 and c == "emissiveStrength":
        return ("emissiveStrength", int(b))
    if a == "externalAssets" and b is not None and _INDEX_RE.match(b) and n == 3 and c == "file":
        return ("externalAssetFile", int(b))
    if a == "shapes" and b is not None and _INDEX_RE.match(b) and n == 4:
        for p in _SHAPE_PARAMS:
            if p[0] == c and p[1] == d:
                return ("shape", int(b), p)
    return None


def _info_of(p):
    k = p[0]
    if k == "nodeVisible":
        return ("bool", False)
    if k == "emissiveStrength":
        return ("float", False)
    if k == "bounding":
        return (_BOUNDING[p[2]][0], False)
    if k == "shape":
        return (p[2][2], False)
    if k == "length":
        return ("int", True)
    return ("ref", True)


def core21_pointer_info(resolved: str):
    p = _parse(resolved)
    return _info_of(p) if p else None


def is_core21_pointer(resolved: str) -> bool:
    return _parse(resolved) is not None


def _is_num(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def _is_num_array(v, n) -> bool:
    return isinstance(v, list) and len(v) == n and all(_is_num(x) for x in v)


def _at(arr, i):
    return arr[i] if isinstance(arr, list) and 0 <= i < len(arr) else None


def resolve_core21_pointer(gltf, resolved: str):
    """Returns None when not a 2.1 pointer, else {"type","readOnly","value","isValid"}."""
    p = _parse(resolved)
    if p is None:
        return None
    typ, ro = _info_of(p)

    def bad():
        return {"type": typ, "readOnly": ro, "value": None, "isValid": False}

    def ok(v):
        return {"type": typ, "readOnly": ro, "value": v, "isValid": True}

    k = p[0]
    if not isinstance(gltf, dict):
        return bad()
    # only the promoted core properties are gated on minVersion >= 2.1
    if k in ("nodeVisible", "emissiveStrength") and not core21_active(gltf):
        return bad()
    if k == "nodeVisible":
        node = _at(gltf.get("nodes"), p[1])
        if not isinstance(node, dict):
            return bad()
        v = node.get("visible")
        return ok(v if isinstance(v, bool) else True)
    if k == "emissiveStrength":
        mat = _at(gltf.get("materials"), p[1])
        if not isinstance(mat, dict):
            return bad()
        v = mat.get("emissiveStrength")
        return ok(v if _is_num(v) else 1)
    if k == "bounding":
        node = _at(gltf.get("nodes"), p[1])
        bv = node.get("boundingVolume") if isinstance(node, dict) else None
        if not isinstance(bv, dict):
            return bad()
        d = _BOUNDING[p[2]][1]
        raw = bv.get(p[2])
        return ok(raw if _is_num_array(raw, len(d)) else list(d))
    if k == "shape":
        shape = _at(gltf.get("shapes"), p[1])
        param = p[2]
        if not isinstance(shape, dict) or shape.get("type") != param[0]:
            return bad()
        grp = shape.get(param[0])
        raw = grp.get(param[1]) if isinstance(grp, dict) else None
        if param[2] == "float3":
            return ok(raw if _is_num_array(raw, 3) else list(param[3]))
        if _is_num(raw):
            return ok(raw)
        return bad() if param[3] is None else ok(param[3])
    if k == "length":
        arr = gltf.get(p[1])
        # absent array: invalid, same as the generic `/x.length` path
        return ok(len(arr)) if isinstance(arr, list) else bad()
    if k == "ref":
        el = _at(gltf.get(p[1]), p[2])
        return ok(f"/{p[1]}/{p[2]}") if isinstance(el, dict) else bad()
    if k == "externalAssetFile":
        el = _at(gltf.get("externalAssets"), p[1])
        f = el.get("file") if isinstance(el, dict) else None
        if not isinstance(f, int) or isinstance(f, bool) or not isinstance(_at(gltf.get("files"), f), dict):
            return bad()
        return ok(f"/files/{f}")
    if k == "nodeExternalAsset":
        node = _at(gltf.get("nodes"), p[1])
        if not isinstance(node, dict):
            return bad()
        ea = node.get("externalAsset")
        return ok(f"/externalAssets/{ea}" if isinstance(ea, int) and not isinstance(ea, bool) else "")
    return bad()
