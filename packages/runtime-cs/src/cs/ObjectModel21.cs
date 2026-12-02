// glTF 2.1 Object Model additions. Line-for-line port of
// packages/kernel/src/object-model-21.ts (see that file's header for the
// gating / default / read-only rules): every pointer here resolves ONLY when
// asset.minVersion >= 2.1. Values are returned as bool / double / double[] /
// string ("/collection/index" reference, "" = null reference).
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using System.Text.Json.Nodes;

namespace GltfiRuntime;

public sealed class Core21Result
{
    public string Type = "";
    public bool ReadOnly;
    public object? Value;
    public bool IsValid;
}

public static class ObjectModel21
{
    private static readonly Regex VersionRe = new(@"^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$");

    public static (long Major, long Minor)? ParseGltfVersion(JsonNode? node)
    {
        if (!JsonUtil.IsString(node))
        {
            return null;
        }
        var m = VersionRe.Match(node!.GetValue<string>());
        return m.Success ? (long.Parse(m.Groups[1].Value), long.Parse(m.Groups[2].Value)) : null;
    }

    public static bool Core21Active(JsonNode? gltf)
    {
        var asset = JsonUtil.GetChild(gltf, "asset");
        var min = ParseGltfVersion(JsonUtil.GetChild(asset, "minVersion"));
        return min != null && (min.Value.Major > 2 || (min.Value.Major == 2 && min.Value.Minor >= 1));
    }

    // min(asset.version, 2.1); absent/unparseable/below 2.0 -> 2.0.
    public static (int Major, int Minor) AssetCapabilityVersion(JsonNode? gltf)
    {
        var v = ParseGltfVersion(JsonUtil.GetChild(JsonUtil.GetChild(gltf, "asset"), "version"));
        return v != null && (v.Value.Major > 2 || (v.Value.Major == 2 && v.Value.Minor >= 1)) ? (2, 1) : (2, 0);
    }

    private sealed class ShapeParam
    {
        public string Group = "";
        public string Prop = "";
        public string Type = "";
        public double[]? Def; // float3 default
        public double? DefScalar; // null => no default
    }

    private static readonly ShapeParam[] ShapeParams =
    {
        new() { Group = "box", Prop = "size", Type = "float3", Def = new[] { 1.0, 1.0, 1.0 } },
        new() { Group = "capsule", Prop = "height", Type = "float", DefScalar = 1.0 },
        new() { Group = "capsule", Prop = "radiusBottom", Type = "float", DefScalar = 0.5 },
        new() { Group = "capsule", Prop = "radiusTop", Type = "float", DefScalar = 0.5 },
        new() { Group = "cylinder", Prop = "height", Type = "float", DefScalar = 2.0 },
        new() { Group = "cylinder", Prop = "radiusBottom", Type = "float", DefScalar = 0.5 },
        new() { Group = "cylinder", Prop = "radiusTop", Type = "float", DefScalar = 0.5 },
        // plane extents: no default (absent == infinite) -> only resolve when present.
        new() { Group = "plane", Prop = "sizeX", Type = "float" },
        new() { Group = "plane", Prop = "sizeZ", Type = "float" },
        new() { Group = "sphere", Prop = "radius", Type = "float", DefScalar = 0.5 }
    };

    private static readonly Dictionary<string, (string Type, double[] Def)> BoundingParams = new()
    {
        ["translation"] = ("float3", new[] { 0.0, 0.0, 0.0 }),
        ["rotation"] = ("float4", new[] { 0.0, 0.0, 0.0, 1.0 }),
        ["scale"] = ("float3", new[] { 1.0, 1.0, 1.0 })
    };

    private sealed class Parsed
    {
        public string Kind = "";
        public int Index;
        public string Collection = "";
        public string Prop = "";
        public ShapeParam? Param;
    }

    private static bool Digits(string? s) => s != null && JsonUtil.IsDigits(s);

    private static Parsed? Parse(string resolved)
    {
        var t = resolved.Split('/', StringSplitOptions.RemoveEmptyEntries);
        string? a = t.Length > 0 ? t[0] : null, b = t.Length > 1 ? t[1] : null, c = t.Length > 2 ? t[2] : null, d = t.Length > 3 ? t[3] : null;
        if (t.Length == 1)
        {
            if (a is "externalAssets.length" or "files.length" or "shapes.length")
            {
                return new Parsed { Kind = "length", Collection = a[..^".length".Length] };
            }
            return null;
        }
        if (t.Length == 2 && Digits(b) && (a is "externalAssets" or "files" or "shapes"))
        {
            return new Parsed { Kind = "ref", Collection = a!, Index = int.Parse(b!) };
        }
        if (a == "nodes" && Digits(b))
        {
            if (t.Length == 3 && c == "visible") return new Parsed { Kind = "nodeVisible", Index = int.Parse(b!) };
            if (t.Length == 3 && c == "externalAsset") return new Parsed { Kind = "nodeExternalAsset", Index = int.Parse(b!) };
            if (t.Length == 4 && c == "boundingVolume" && d != null && BoundingParams.ContainsKey(d))
            {
                return new Parsed { Kind = "bounding", Index = int.Parse(b!), Prop = d };
            }
            return null;
        }
        if (a == "materials" && Digits(b) && t.Length == 3 && c == "emissiveStrength")
        {
            return new Parsed { Kind = "emissiveStrength", Index = int.Parse(b!) };
        }
        if (a == "externalAssets" && Digits(b) && t.Length == 3 && c == "file")
        {
            return new Parsed { Kind = "externalAssetFile", Index = int.Parse(b!) };
        }
        if (a == "shapes" && Digits(b) && t.Length == 4)
        {
            var p = ShapeParams.FirstOrDefault(x => x.Group == c && x.Prop == d);
            if (p != null) return new Parsed { Kind = "shape", Index = int.Parse(b!), Param = p };
        }
        return null;
    }

    private static (string Type, bool ReadOnly) InfoOf(Parsed p) => p.Kind switch
    {
        "nodeVisible" => ("bool", false),
        "emissiveStrength" => ("float", false),
        "bounding" => (BoundingParams[p.Prop].Type, false),
        "shape" => (p.Param!.Type, false),
        "length" => ("int", true),
        _ => ("ref", true)
    };

    // Static description of a 2.1 core pointer, or null.
    public static (string Type, bool ReadOnly)? Core21PointerInfo(string resolved)
    {
        var p = Parse(resolved);
        return p == null ? null : InfoOf(p);
    }

    private static double[]? NumberArray(JsonNode? n, int len)
    {
        var arr = JsonUtil.ReadNumberArray(n);
        return arr != null && arr.Length == len && arr.All(double.IsFinite) ? arr : null;
    }

    private static JsonNode? At(JsonNode? gltf, string key, int index)
    {
        var arr = JsonUtil.GetChild(gltf, key) as JsonArray;
        return arr != null && index >= 0 && index < arr.Count ? arr[index] : null;
    }

    // Null when `resolved` is not a 2.1 core pointer.
    public static Core21Result? ResolveCore21Pointer(JsonNode? gltf, string resolved)
    {
        var p = Parse(resolved);
        if (p == null)
        {
            return null;
        }
        var (type, ro) = InfoOf(p);
        Core21Result Bad() => new() { Type = type, ReadOnly = ro, Value = null, IsValid = false };
        Core21Result Ok(object? v) => new() { Type = type, ReadOnly = ro, Value = v, IsValid = true };
        // only the promoted core properties are gated on minVersion >= 2.1
        if (gltf == null || ((p.Kind == "nodeVisible" || p.Kind == "emissiveStrength") && !Core21Active(gltf)))
        {
            return Bad();
        }
        switch (p.Kind)
        {
            case "nodeVisible":
            {
                var node = At(gltf, "nodes", p.Index) as JsonObject;
                if (node == null) return Bad();
                var v = JsonUtil.GetChild(node, "visible");
                return Ok(JsonUtil.IsBool(v) ? v!.GetValue<bool>() : true);
            }
            case "emissiveStrength":
            {
                var mat = At(gltf, "materials", p.Index) as JsonObject;
                if (mat == null) return Bad();
                return Ok(JsonUtil.TryGetNumber(JsonUtil.GetChild(mat, "emissiveStrength"), out var e) ? e : 1.0);
            }
            case "bounding":
            {
                var bv = JsonUtil.GetChild(At(gltf, "nodes", p.Index), "boundingVolume") as JsonObject;
                if (bv == null) return Bad();
                var spec = BoundingParams[p.Prop];
                return Ok(NumberArray(JsonUtil.GetChild(bv, p.Prop), spec.Def.Length) ?? (double[])spec.Def.Clone());
            }
            case "shape":
            {
                var shape = At(gltf, "shapes", p.Index) as JsonObject;
                if (shape == null || JsonUtil.AsString(JsonUtil.GetChild(shape, "type")) != p.Param!.Group) return Bad();
                var raw = JsonUtil.GetChild(JsonUtil.GetChild(shape, p.Param.Group), p.Param.Prop);
                if (p.Param.Type == "float3")
                {
                    return Ok(NumberArray(raw, 3) ?? (double[])p.Param.Def!.Clone());
                }
                if (JsonUtil.TryGetNumber(raw, out var num)) return Ok(num);
                return p.Param.DefScalar == null ? Bad() : Ok(p.Param.DefScalar.Value);
            }
            case "length":
            {
                var arr = JsonUtil.GetChild(gltf, p.Collection) as JsonArray;
                // absent array: invalid, same as the generic `/x.length` path
                return arr != null ? Ok((double)arr.Count) : Bad();
            }
            case "ref":
            {
                return At(gltf, p.Collection, p.Index) is JsonObject ? Ok($"/{p.Collection}/{p.Index}") : Bad();
            }
            case "externalAssetFile":
            {
                var el = At(gltf, "externalAssets", p.Index) as JsonObject;
                var file = el != null ? JsonUtil.AsIndex(JsonUtil.GetChild(el, "file")) : null;
                if (el == null || file == null || At(gltf, "files", file.Value) == null) return Bad();
                return Ok($"/files/{file.Value}");
            }
            case "nodeExternalAsset":
            {
                var node = At(gltf, "nodes", p.Index) as JsonObject;
                if (node == null) return Bad();
                var ea = JsonUtil.AsIndex(JsonUtil.GetChild(node, "externalAsset"));
                return Ok(ea != null ? $"/externalAssets/{ea.Value}" : "");
            }
        }
        return Bad();
    }
}
