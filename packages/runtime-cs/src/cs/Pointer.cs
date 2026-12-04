// JSON Pointer Template resolver for compiled Engine.PtrGet/Engine.PtrSet
// calls. Transcribed from packages/runtime-py/src/py/gltfi_runtime/
// pointer.py (itself transcribed from packages/runtime-lib/src/pointer.ts):
// plain property/array traversal, TRS defaults, node matrix/globalMatrix
// (get + set), morph-target weights (get + set), ref-typed sibling-
// collection reads, and the KHR_interactivity host-fed/runtime virtual
// pointers. 0-based throughout. The glTF document is represented as a
// mutable System.Text.Json.Nodes.JsonNode? tree (JsonObject/JsonArray/
// JsonValue) — see JsonUtil.cs's own header for why this representation
// was chosen (the C# analog of Python's json.loads-decoded dict/list, or
// JS's parsed object: mutable, so ptr_set/animation channel writes can
// mutate it in place). Resolved pointers are additionally gated by the Object
// Model table (OmTableRows, ported from kernel object-model-table.ts): get/set/
// interpolate fail on unknown templates, out-of-range indices, type mismatches
// and (set/interpolate) read-only properties; `extras` pointers stay generic.
using System;
using System.Collections.Generic;
using System.Text.Json.Nodes;

namespace GltfiRuntime;

public sealed class PointerHost
{
    public JsonNode? Gltf;
    // Extension Object Model templates of this engine instance (Pointer.BuildOmExtensions).
    public IReadOnlyDictionary<string, Pointer.OmEntry>? OmExtensions;
    public Func<string, bool>? IsDelayActive;
    public Func<int, bool>? IsAnimationPlaying;
    public Func<int, (double Playhead, double VirtualPlayhead)>? GetAnimationPlayhead;
    public double[]? ActiveCameraPosition;
    public double[]? ActiveCameraRotation;
    // Null (or a Type that does not match the pointer's kind) => the
    // projection pointers read NaN (spec "Active Camera State").
    public ActiveCameraProjection? ActiveCameraProjection;
    public Action<string, object>? OnPointerSet;
    // Spec pointer/set step 5: called by PtrSet (below) after a successful
    // write, with the same fully-resolved pointer string PtrInterpPrepare
    // keys its scheduler table entries on — so this actually hits a matching
    // in-flight pointer/interpolate and silently drops its done flow. Wired
    // by Engine.cs to `_scheduler.KillPointerInterp`. Not called by PtrGet
    // (read-only), on a failed/rejected PtrSet, or by WritePointerRaw (the
    // scheduler's OWN interpolation-tick writes, which must never self-kill).
    public Action<string>? KillPointerInterp;
}

// Mirrors kernel/src/active-camera.ts ActiveCameraProjection. Type is
// "perspective" (aspectRatio, yfov, znear, zfar) or "orthographic" (xmag,
// ymag, znear, zfar); the four numbers are stored in Values in that order.
public sealed class ActiveCameraProjection
{
    public readonly string Type;
    public readonly double[] Values;
    public ActiveCameraProjection(string type, double a, double b, double znear, double zfar)
    {
        Type = type;
        Values = new[] { a, b, znear, zfar };
    }
}

public readonly struct PtrResult
{
    public readonly object? Value;
    public readonly bool IsValid;
    public PtrResult(object? value, bool isValid)
    {
        Value = value;
        IsValid = isValid;
    }
}

public static class Pointer
{
    // Object Model pointer table (generated from packages/kernel/src/object-model-table.ts by
    // scripts/gen-om-table.mjs; rows are "shape|type|access", `#` = any index segment).
    // BEGIN GENERATED OM TABLE
    static readonly string[] OmTableRows = new string[] {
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
    };
    // END GENERATED OM TABLE

    // ---- Object Model table helpers (kernel object-model-table.ts) ----------
    // Three rules applied on top of the generic JSON walk:
    //   1. A resolved pointer must match a table template ("shape": `#` for every
    //      all-digit segment) or sit under an `extras` object (left to the generic
    //      walk). Otherwise pointer/get is invalid and pointer/set fails.
    //   2. Every array index must address an existing element (weights indices
    //      are checked by the weights resolvers, `.length` is always defined).
    //   3. The template's type must equal the node's configured type, and a
    //      pointer/set target must be "rw".
    public sealed record OmEntry(string Shape, string Type, string Access)
    {
        // Owning extension of a registered (draft / vendor) row; null for built-in rows.
        public string? Extension { get; init; }
    }

    // A host-supplied extension Object Model row (draft / vendor extensions):
    // `Template` uses the spec's `{}` / `[]` placeholders, `Type` is an Object
    // Model type ("bool" | "int" | "float" | "float2" | "float3" | "float4" |
    // "float4x4" | "ref"), `Access` is "rw" or "ro". Passed to the Engine
    // constructor (instance-scoped; no static state).
    public sealed record OmExtensionRow(string Template, string Type, string Access, string Extension);

    private static readonly HashSet<string> OmTypes = new(StringComparer.Ordinal)
    {
        "bool", "int", "float", "float2", "float3", "float4", "float4x4", "ref"
    };

    public static string OmTemplateToShape(string template)
    {
        if (string.IsNullOrEmpty(template) || template[0] != '/' || template.Length < 2)
        {
            throw new ArgumentException("Object Model template must start with \"/\": " + template);
        }
        var segs = template.Substring(1).Split('/');
        for (var i = 0; i < segs.Length; i++)
        {
            var seg = segs[i];
            if (seg.Length == 0)
            {
                throw new ArgumentException("Object Model template has an empty segment: " + template);
            }
            if (seg.Length >= 2 && ((seg[0] == '{' && seg[^1] == '}') || (seg[0] == '[' && seg[^1] == ']'))
                && seg.IndexOfAny(new[] { '{', '}', '[', ']' }, 1, seg.Length - 2) < 0)
            {
                segs[i] = "#";
            }
        }
        return "/" + string.Join("/", segs);
    }

    // Mirrors kernel ObjectModelRegistry.register: malformed rows, rows shadowing
    // a built-in template, rows outside /extensions/<extension>/ and
    // KHR_interactivity rows throw ArgumentException; nothing is shared between
    // engine instances.
    public static IReadOnlyDictionary<string, OmEntry> BuildOmExtensions(IEnumerable<OmExtensionRow>? rows)
    {
        var map = new Dictionary<string, OmEntry>(StringComparer.Ordinal);
        if (rows == null)
        {
            return map;
        }
        foreach (var row in rows)
        {
            if (string.IsNullOrEmpty(row.Extension))
            {
                throw new ArgumentException("Object Model row " + row.Template + " has no extension name");
            }
            if (row.Extension == "KHR_interactivity")
            {
                throw new ArgumentException("KHR_interactivity pointers are runtime-defined and cannot be registered");
            }
            if (!OmTypes.Contains(row.Type))
            {
                throw new ArgumentException("Object Model row " + row.Template + ": unsupported type " + row.Type);
            }
            if (row.Access != "rw" && row.Access != "ro")
            {
                throw new ArgumentException("Object Model row " + row.Template + ": access must be \"rw\" or \"ro\"");
            }
            var shape = OmTemplateToShape(row.Template);
            if (!shape.Contains("/extensions/" + row.Extension + "/", StringComparison.Ordinal))
            {
                throw new ArgumentException("Object Model row " + row.Template + " must sit under /extensions/" + row.Extension + "/");
            }
            if (OmByShape.ContainsKey(shape))
            {
                throw new ArgumentException("Object Model row " + row.Template + " shadows a built-in template");
            }
            if (map.TryGetValue(shape, out var existing) && existing.Extension != row.Extension)
            {
                throw new ArgumentException("Object Model row " + row.Template + " is already registered by " + existing.Extension);
            }
            map[shape] = new OmEntry(shape, row.Type, row.Access) { Extension = row.Extension };
        }
        return map;
    }

    private static readonly Dictionary<string, OmEntry> OmByShape = BuildOmIndex();

    private static Dictionary<string, OmEntry> BuildOmIndex()
    {
        var map = new Dictionary<string, OmEntry>(StringComparer.Ordinal);
        foreach (var row in OmTableRows)
        {
            var parts = row.Split('|');
            map[parts[0]] = new OmEntry(parts[0], parts[1], parts[2]);
        }
        return map;
    }

    // Replaces every all-digit segment with `#`.
    public static string OmShape(string resolved)
    {
        var tokens = SplitTokens(resolved);
        for (var i = 0; i < tokens.Count; i++)
        {
            if (JsonUtil.IsDigits(tokens[i]))
            {
                tokens[i] = "#";
            }
        }
        return "/" + string.Join("/", tokens);
    }

    public static bool IsExtrasPointer(string resolved) => SplitTokens(resolved).Contains("extras");

    public static OmEntry? LookupObjectModelPointer(string resolved, IReadOnlyDictionary<string, OmEntry>? omExt = null)
    {
        var shape = OmShape(resolved);
        if (OmByShape.TryGetValue(shape, out var e))
        {
            return e;
        }
        return omExt != null && omExt.TryGetValue(shape, out var x) ? x : null;
    }

    public static bool OmIndicesInRange(JsonNode? gltf, string resolved)
    {
        var tokens = SplitTokens(resolved);
        JsonNode? cur = gltf;
        for (var i = 0; i < tokens.Count; i++)
        {
            var token = tokens[i];
            if (token.EndsWith(".length"))
            {
                return true;
            }
            if (JsonUtil.IsDigits(token))
            {
                if (i > 0 && tokens[i - 1] == "weights")
                {
                    return true;
                }
                if (cur is not JsonArray arr || !double.TryParse(token, System.Globalization.NumberStyles.None, System.Globalization.CultureInfo.InvariantCulture, out var index) || index >= arr.Count)
                {
                    return false;
                }
                cur = arr[(int)index];
            }
            else
            {
                cur = cur == null ? null : JsonUtil.GetChild(cur, token);
            }
        }
        return true;
    }

    private const string OmLights = "/extensions/KHR_lights_punctual/lights";
    private static readonly Dictionary<string, string> OmRefTargets = new()
    {
        ["camera"] = "/cameras", ["mesh"] = "/meshes", ["skin"] = "/skins", ["material"] = "/materials",
        ["skeleton"] = "/nodes", ["light"] = OmLights, ["scene"] = "/scenes"
    };
    private static readonly Dictionary<string, string> OmRefArrays = new() { ["children"] = "/nodes", ["nodes"] = "/nodes", ["joints"] = "/nodes" };

    private static int OmCollectionLength(JsonNode? gltf, string collection)
    {
        JsonNode? cur = gltf;
        foreach (var token in collection.Split('/', StringSplitOptions.RemoveEmptyEntries))
        {
            cur = cur == null ? null : JsonUtil.GetChild(cur, token);
        }
        return cur is JsonArray a ? a.Count : 0;
    }

    private static JsonNode? OmWalk(JsonNode? gltf, List<string> tokens)
    {
        JsonNode? cur = gltf;
        foreach (var token in tokens)
        {
            cur = cur == null ? null : JsonUtil.GetChild(cur, token);
        }
        return cur;
    }

    private static string OmRefString(string target, double v) =>
        $"{target}/{(v == Math.Floor(v) && Math.Abs(v) < 1e15 ? ((long)v).ToString(System.Globalization.CultureInfo.InvariantCulture) : v.ToString("R", System.Globalization.CultureInfo.InvariantCulture))}";

    // Value of a `ref`-typed template ("/collection/index" strings). Callers
    // must have checked OmIndicesInRange first.
    public static PtrResult ResolveOmRef(JsonNode? gltf, string resolved)
    {
        var tokens = SplitTokens(resolved);
        var invalid = new PtrResult("", false);
        var last = tokens.Count > 0 ? tokens[^1] : "";
        if (JsonUtil.IsDigits(last))
        {
            var parentName = tokens.Count >= 2 ? tokens[^2] : "";
            if (OmRefArrays.TryGetValue(parentName, out var arrTarget) && tokens.Count > 2)
            {
                if (!JsonUtil.TryGetNumber(OmWalk(gltf, tokens), out var idx) || idx >= OmCollectionLength(gltf, arrTarget))
                {
                    return invalid;
                }
                return new PtrResult(OmRefString(arrTarget, idx), true);
            }
            return new PtrResult("/" + string.Join("/", tokens), true);
        }
        if (last == "parent")
        {
            var nodeIndex = tokens.Count > 1 && double.TryParse(tokens[1], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var ni) ? ni : double.NaN;
            if ((gltf as JsonObject)?["nodes"] is JsonArray nodes)
            {
                for (var i = 0; i < nodes.Count; i++)
                {
                    if (nodes[i] is JsonObject n && n["children"] is JsonArray ch)
                    {
                        foreach (var c in ch)
                        {
                            if (JsonUtil.TryGetNumber(c, out var cv) && cv == nodeIndex)
                            {
                                return new PtrResult($"/nodes/{i}", true);
                            }
                        }
                    }
                }
            }
            return invalid;
        }
        if (!OmRefTargets.TryGetValue(last, out var target))
        {
            return invalid;
        }
        if (!JsonUtil.TryGetNumber(OmWalk(gltf, tokens), out var v) || v < 0 || v >= OmCollectionLength(gltf, target))
        {
            return invalid;
        }
        return new PtrResult(OmRefString(target, v), true);
    }

    // Type-agnostic structural gate shared by pointer/get and pointer/set:
    // the matched entry, or null when unresolvable.
    public static OmEntry? ResolveObjectModelEntry(JsonNode? gltf, string resolved, IReadOnlyDictionary<string, OmEntry>? omExt = null)
    {
        if (IsExtrasPointer(resolved))
        {
            return null;
        }
        var entry = LookupObjectModelPointer(resolved, omExt);
        if (entry == null || !OmIndicesInRange(gltf, resolved))
        {
            return null;
        }
        return entry;
    }

    // pointer/get gate (Specification.adoc pointer/get step 4): returns false
    // when the pointer cannot be resolved or its Object Model type differs
    // from `signature`; `extras` is set for pointers under an `extras` object
    // (caller falls back to the generic walk). Compatibility shim: `/scene` is
    // still read as `int` by the pinned Khronos corpus; writes stay `ref`.
    private static bool GateObjectModelGet(JsonNode? gltf, string resolved, string signature, out bool extras, IReadOnlyDictionary<string, OmEntry>? omExt = null)
    {
        extras = false;
        if (IsExtrasPointer(resolved))
        {
            extras = true;
            return true;
        }
        var entry = ResolveObjectModelEntry(gltf, resolved, omExt);
        if (entry != null && entry.Shape == "/scene" && signature == "int")
        {
            return true;
        }
        return entry != null && entry.Type == signature;
    }

    private static string DecodeToken(string token) => token.Replace("~1", "/").Replace("~0", "~");

    private static bool HasStaticMatrix(JsonNode? node)
        => node is JsonObject o && JsonUtil.ReadNumberArray(o["matrix"]) is { Length: 16 };

    private static double[] ComputeLocalMatrix(JsonNode? node)
    {
        if (node is JsonObject obj)
        {
            var m = JsonUtil.ReadNumberArray(obj["matrix"]);
            if (m != null && m.Length == 16)
            {
                return m;
            }
            var t = JsonUtil.ReadNumberArray(obj["translation"]) ?? new double[] { 0, 0, 0 };
            var r = JsonUtil.ReadNumberArray(obj["rotation"]) ?? new double[] { 0, 0, 0, 1 };
            var s = JsonUtil.ReadNumberArray(obj["scale"]) ?? new double[] { 1, 1, 1 };
            return KMath.Mat4Compose(t, r, s);
        }
        return KMath.Mat4Compose(new double[] { 0, 0, 0 }, new double[] { 0, 0, 0, 1 }, new double[] { 1, 1, 1 });
    }

    private static int FindParent(JsonNode? gltf, int nodeIndex)
    {
        var nodes = (gltf as JsonObject)?["nodes"] as JsonArray;
        if (nodes == null)
        {
            return -1;
        }
        for (var i = 0; i < nodes.Count; i++)
        {
            if (nodes[i] is JsonObject nodeObj && nodeObj["children"] is JsonArray children)
            {
                foreach (var c in children)
                {
                    var idx = JsonUtil.AsIndex(c);
                    if (idx == nodeIndex)
                    {
                        return i;
                    }
                }
            }
        }
        return -1;
    }

    private static double[] ComputeGlobalMatrix(JsonNode? gltf, int nodeIndex, Dictionary<int, double[]> cache)
    {
        if (cache.TryGetValue(nodeIndex, out var cached))
        {
            return cached;
        }
        var nodes = (gltf as JsonObject)?["nodes"] as JsonArray;
        JsonNode? nodeNode = nodes != null && nodeIndex >= 0 && nodeIndex < nodes.Count ? nodes[nodeIndex] : null;
        var local = ComputeLocalMatrix(nodeNode);
        var parent = FindParent(gltf, nodeIndex);
        var global = parent >= 0 ? KMath.Mat4Mul(ComputeGlobalMatrix(gltf, parent, cache), local) : local;
        cache[nodeIndex] = global;
        return global;
    }

    private static int GetMeshTargetCount(JsonObject? mesh)
    {
        if (mesh?["primitives"] is not JsonArray primitives || primitives.Count == 0)
        {
            return 0;
        }
        return primitives[0] is JsonObject prim0 && prim0["targets"] is JsonArray targets ? targets.Count : 0;
    }

    private static int? FindMeshNodeIndex(JsonNode? gltf, int startIndex)
    {
        var nodes = (gltf as JsonObject)?["nodes"] as JsonArray;
        if (nodes == null || startIndex < 0 || startIndex >= nodes.Count)
        {
            return null;
        }
        var visited = new HashSet<int>();
        var queue = new Queue<int>();
        queue.Enqueue(startIndex);
        while (queue.Count > 0)
        {
            var index = queue.Dequeue();
            if (visited.Contains(index))
            {
                continue;
            }
            visited.Add(index);
            var node = index >= 0 && index < nodes.Count ? nodes[index] as JsonObject : null;
            if (node != null && JsonUtil.IsNumber(node["mesh"]))
            {
                return index;
            }
            if (node?["children"] is JsonArray children)
            {
                foreach (var c in children)
                {
                    var idx = JsonUtil.AsIndex(c);
                    if (idx != null)
                    {
                        queue.Enqueue(idx.Value);
                    }
                }
            }
        }
        return null;
    }

    // A pointer addressing a property whose value is an index into a sibling
    // top-level collection resolves (when read with type "ref") to a
    // reference to that collection element.
    private static readonly Dictionary<string, string> RefCollections = new()
    {
        ["mesh"] = "meshes", ["camera"] = "cameras", ["skin"] = "skins", ["material"] = "materials",
        ["scene"] = "scenes", ["node"] = "nodes", ["children"] = "nodes", ["parent"] = "nodes",
        ["nodes"] = "nodes", ["joints"] = "nodes", ["skeleton"] = "nodes", ["animations"] = "animations",
        ["meshes"] = "meshes", ["cameras"] = "cameras", ["skins"] = "skins", ["materials"] = "materials",
        ["scenes"] = "scenes", ["lights"] = "lights"
    };

    private static PtrResult ResolvePointerRef(JsonNode? gltf, string resolved)
    {
        var tokens = SplitTokens(resolved);
        if (tokens.Count == 0)
        {
            return new PtrResult("", false);
        }
        var last = tokens[^1];
        var isIndex = JsonUtil.IsDigits(last);
        var propToken = isIndex ? tokens[^2] : last;
        if (!RefCollections.TryGetValue(propToken, out var collection))
        {
            return new PtrResult("", false);
        }
        var parentTokenCount = isIndex ? tokens.Count - 2 : tokens.Count - 1;
        JsonNode? current = gltf;
        for (var i = 0; i < parentTokenCount; i++)
        {
            if (current == null)
            {
                return new PtrResult("", false);
            }
            current = JsonUtil.GetChild(current, tokens[i]);
        }
        if (current == null)
        {
            return new PtrResult("", false);
        }
        JsonNode? raw;
        if (isIndex)
        {
            var sub = current is JsonObject co ? co[propToken] : null;
            var idx = int.Parse(last);
            raw = sub is JsonArray subArr && idx >= 0 && idx < subArr.Count ? subArr[idx] : null;
        }
        else
        {
            raw = current is JsonObject co2 ? co2[propToken] : null;
        }
        if (isIndex && raw is JsonObject or JsonArray)
        {
            return new PtrResult("/" + string.Join("/", tokens), true);
        }
        if (!JsonUtil.TryGetNumber(raw, out var num))
        {
            return new PtrResult("", true);
        }
        return new PtrResult($"/{collection}/{(int)Math.Floor(num)}", true);
    }

    private static PtrResult ResolveWeightsLength(JsonNode? gltf, int? nodeIndex, int? meshIndex)
    {
        var nodesTop = (gltf as JsonObject)?["nodes"] as JsonArray;
        var meshesTop = (gltf as JsonObject)?["meshes"] as JsonArray;
        if (nodeIndex != null)
        {
            var meshNodeIndex = FindMeshNodeIndex(gltf, nodeIndex.Value);
            var meshNode = meshNodeIndex != null && nodesTop != null && meshNodeIndex.Value < nodesTop.Count ? nodesTop[meshNodeIndex.Value] as JsonObject : null;
            JsonObject? mesh = null;
            if (meshNode != null && JsonUtil.AsIndex(meshNode["mesh"]) is int mi && meshesTop != null && mi >= 0 && mi < meshesTop.Count)
            {
                mesh = meshesTop[mi] as JsonObject;
            }
            if (mesh == null)
            {
                return new PtrResult(0.0, false);
            }
            var targetCount = GetMeshTargetCount(mesh);
            if (meshNode?["weights"] is JsonArray w1)
            {
                return new PtrResult((double)w1.Count, true);
            }
            if (mesh["weights"] is JsonArray w2)
            {
                return new PtrResult((double)w2.Count, true);
            }
            return new PtrResult((double)targetCount, true);
        }
        // `/meshes/{}/weights` is not an Object Model pointer for this
        // extension (only `/nodes/{}/weights`, resolved through the node's
        // mesh), so `meshes/{}/weights.length` is invalid.
        return new PtrResult(0.0, false);
    }

    private static List<string> SplitTokens(string resolved)
    {
        var parts = resolved.Split('/');
        var outList = new List<string>();
        foreach (var p in parts)
        {
            if (p.Length != 0)
            {
                outList.Add(DecodeToken(p));
            }
        }
        return outList;
    }

    // Result.Value is one of: null, double, double[], JsonArray (matrix
    // arrays are always returned as double[] here) — resolved BEFORE type
    // validation (`_value_matches_type` in the Python oracle); PtrGet below
    // performs that check afterward.
    private static PtrResult ResolvePointerValue(JsonNode? gltf, string resolved)
    {
        // glTF 2.1 core Object Model pointers (ObjectModel21.cs), gated on minVersion >= 2.1.
        var core21 = ObjectModel21.ResolveCore21Pointer(gltf, resolved);
        if (core21 != null)
        {
            return new PtrResult(core21.Value, core21.IsValid);
        }
        var tokens = SplitTokens(resolved);
        JsonNode? current = gltf;
        int? nodeIndex = null;
        int? meshIndex = null;
        var nodesTop = (gltf as JsonObject)?["nodes"] as JsonArray;
        var meshesTop = (gltf as JsonObject)?["meshes"] as JsonArray;

        for (var i = 0; i < tokens.Count; i++)
        {
            var token = tokens[i];
            if (current == null)
            {
                // ObjectModel.adoc: `*.length` of an array that is not defined is 0,
                // including the array of an extension object the asset lacks.
                if (token.EndsWith(".length") && i >= 2 && tokens[i - 2] == "extensions" && i == tokens.Count - 1)
                {
                    return new PtrResult(0.0, true);
                }
                return new PtrResult(null, false);
            }
            if (token.EndsWith(".length"))
            {
                var baseName = token[..^".length".Length];
                if (baseName == "weights")
                {
                    return ResolveWeightsLength(gltf, nodeIndex, meshIndex);
                }
                if (current is not JsonObject curObj)
                {
                    return new PtrResult(0.0, false);
                }
                if (!curObj.ContainsKey(baseName) || curObj[baseName] == null)
                {
                    return new PtrResult(0.0, true);
                }
                var next = curObj[baseName];
                var isArr = next is JsonArray;
                return new PtrResult(isArr ? (double)((JsonArray)next!).Count : 0.0, isArr);
            }
            if ((token == "matrix" || token == "globalMatrix") && nodeIndex != null)
            {
                if (token == "matrix")
                {
                    var nodeNode = nodesTop != null && nodeIndex.Value < nodesTop.Count ? nodesTop[nodeIndex.Value] : null;
                    return new PtrResult(ComputeLocalMatrix(nodeNode), true);
                }
                return new PtrResult(ComputeGlobalMatrix(gltf, nodeIndex.Value, new Dictionary<int, double[]>()), true);
            }
            if (token == "[]")
            {
                return new PtrResult(null, false);
            }

            // ObjectModel.adoc: a node with a static `matrix` has translation = last
            // column of the matrix; rotation and scale are undefined.
            if (nodeIndex != null && nodesTop != null && nodeIndex.Value < nodesTop.Count && ReferenceEquals(current, nodesTop[nodeIndex.Value])
                && HasStaticMatrix(current) && (token == "translation" || token == "rotation" || token == "scale"))
            {
                if (token == "translation")
                {
                    var sm = JsonUtil.ReadNumberArray(((JsonObject)current!)["matrix"])!;
                    return new PtrResult(new double[] { sm[12], sm[13], sm[14] }, true);
                }
                return new PtrResult(null, false);
            }

            if (nodeIndex != null && nodesTop != null && nodeIndex.Value < nodesTop.Count && ReferenceEquals(current, nodesTop[nodeIndex.Value])
                && (current is not JsonObject curObj2 || !curObj2.ContainsKey(token)))
            {
                if (token == "translation")
                {
                    return new PtrResult(new double[] { 0.0, 0.0, 0.0 }, true);
                }
                if (token == "rotation")
                {
                    return new PtrResult(new double[] { 0.0, 0.0, 0.0, 1.0 }, true);
                }
                if (token == "scale")
                {
                    return new PtrResult(new double[] { 1.0, 1.0, 1.0 }, true);
                }
            }

            var weightsHandled = false;
            if (token == "weights")
            {
                var nextToken = i + 1 < tokens.Count ? tokens[i + 1] : null;
                var hasIndex = nextToken != null && JsonUtil.IsDigits(nextToken.TrimStart('-'));
                if (!hasIndex)
                {
                    return new PtrResult(null, false);
                }
                if (nodeIndex != null)
                {
                    var meshNodeIndex = FindMeshNodeIndex(gltf, nodeIndex.Value);
                    var meshNode = meshNodeIndex != null && nodesTop != null && meshNodeIndex.Value < nodesTop.Count ? nodesTop[meshNodeIndex.Value] as JsonObject : null;
                    JsonObject? mesh = null;
                    if (meshNode != null && JsonUtil.AsIndex(meshNode["mesh"]) is int mi && meshesTop != null && mi >= 0 && mi < meshesTop.Count)
                    {
                        mesh = meshesTop[mi] as JsonObject;
                    }
                    if (mesh == null)
                    {
                        return new PtrResult(null, false);
                    }
                    var targetCount = GetMeshTargetCount(mesh);
                    if (meshNode?["weights"] is JsonArray)
                    {
                        current = meshNode["weights"];
                        weightsHandled = true;
                    }
                    else if (mesh["weights"] is JsonArray)
                    {
                        current = mesh["weights"];
                        weightsHandled = true;
                    }
                    else if (targetCount > 0)
                    {
                        current = JsonUtil.ToArray(Fill(targetCount, 0.5));
                        weightsHandled = true;
                    }
                    else
                    {
                        return new PtrResult(null, false);
                    }
                }
                else if (meshIndex != null)
                {
                    // `/meshes/{}/weights/N` is not a pointer of this extension.
                    return new PtrResult(null, false);
                }
            }

            if (!weightsHandled)
            {
                if (JsonUtil.IsDigits(token.TrimStart('-')) && current is JsonArray curArr)
                {
                    var index = int.Parse(token);
                    if (index < 0 || index >= curArr.Count)
                    {
                        return new PtrResult(null, false);
                    }
                    var next = curArr[index];
                    if (next != null)
                    {
                        if (nodesTop != null && index >= 0 && index < nodesTop.Count && ReferenceEquals(next, nodesTop[index]))
                        {
                            nodeIndex = index;
                        }
                        if (meshesTop != null && index >= 0 && index < meshesTop.Count && ReferenceEquals(next, meshesTop[index]))
                        {
                            meshIndex = index;
                        }
                    }
                    current = next;
                }
                else
                {
                    current = current is JsonObject co ? (co.ContainsKey(token) ? co[token] : null) : null;
                }
            }
        }

        return ExtractLeaf(current);
    }

    private static double[] Fill(int count, double value)
    {
        var arr = new double[count];
        for (var i = 0; i < count; i++)
        {
            arr[i] = value;
        }
        return arr;
    }

    // Converts a terminal JsonNode into the plain-CLR-value shape PtrGet's
    // caller expects: bool, double, double[] (for a JsonArray of numbers),
    // string, or null. Mirrors what a Python dict/list/scalar leaf already
    // IS natively (no conversion needed there) / what a JS value already is.
    private static PtrResult ExtractLeaf(JsonNode? current)
    {
        if (current == null)
        {
            return new PtrResult(null, false);
        }
        if (JsonUtil.IsBool(current))
        {
            return new PtrResult(current.GetValue<bool>(), true);
        }
        if (JsonUtil.TryGetNumber(current, out var num))
        {
            return new PtrResult(num, true);
        }
        if (JsonUtil.IsString(current))
        {
            return new PtrResult(current.GetValue<string>(), true);
        }
        if (current is JsonArray arr)
        {
            var nums = JsonUtil.ReadNumberArray(arr);
            // A non-numeric array still EXISTS (canWritePointer's container
            // check); callers' ValueMatchesType rejects the JsonNode value.
            return nums != null ? new PtrResult(nums, true) : new PtrResult(current, true);
        }
        // JsonObject or anything else: exists, but is not a leaf value type
        // this runtime ever reads/writes as a KHR_interactivity value.
        return new PtrResult(current, true);
    }

    // ---------------------------------------------------------------------
    // Writing.
    // ---------------------------------------------------------------------

    private static bool SetPointerValue(JsonNode? gltf, string resolved, object value)
    {
        if (gltf is not JsonObject) { /* still proceed like Python (gltf may be any dict-shaped node) */ }
        var tokens = SplitTokens(resolved);
        JsonNode? current = gltf;
        JsonNode? parent = null;
        object? parentKey = null; // string (object key) or int (array index)
        int? nodeIndex = null;
        int? meshIndex = null;
        var nodesTop = (gltf as JsonObject)?["nodes"] as JsonArray;
        var meshesTop = (gltf as JsonObject)?["meshes"] as JsonArray;

        for (var i = 0; i < tokens.Count; i++)
        {
            var token = tokens[i];
            var isLast = i == tokens.Count - 1;
            if (token.EndsWith(".length") || token == "globalMatrix")
            {
                return false;
            }
            if (token == "matrix" && isLast && nodeIndex != null && nodesTop != null && nodesTop[nodeIndex.Value] is JsonObject matNodeObj)
            {
                matNodeObj["matrix"] = ToJsonValue(value);
                return true;
            }
            // Static-matrix node: translation writes the matrix's last column,
            // rotation / scale are undefined pointers (ObjectModel.adoc).
            if (isLast && nodeIndex != null && nodesTop != null && nodeIndex.Value < nodesTop.Count && ReferenceEquals(current, nodesTop[nodeIndex.Value])
                && HasStaticMatrix(current) && (token == "translation" || token == "rotation" || token == "scale"))
            {
                if (token != "translation" || value is not double[] tv || tv.Length != 3)
                {
                    return false;
                }
                var nm = JsonUtil.ReadNumberArray(((JsonObject)current!)["matrix"])!;
                nm[12] = tv[0];
                nm[13] = tv[1];
                nm[14] = tv[2];
                ((JsonObject)current!)["matrix"] = ToJsonValue(nm);
                return true;
            }
            var nextToken = i + 1 < tokens.Count ? tokens[i + 1] : null;
            var nextIsIndex = nextToken != null && JsonUtil.IsDigits(nextToken.TrimStart('-'));

            if (token == "weights")
            {
                if (!nextIsIndex)
                {
                    return false;
                }
                if (nodeIndex != null)
                {
                    var meshNodeIndex = FindMeshNodeIndex(gltf, nodeIndex.Value);
                    var meshNode = meshNodeIndex != null && nodesTop != null && meshNodeIndex.Value < nodesTop.Count ? nodesTop[meshNodeIndex.Value] as JsonObject : null;
                    JsonObject? mesh = null;
                    if (meshNode != null && JsonUtil.AsIndex(meshNode["mesh"]) is int mi && meshesTop != null && mi >= 0 && mi < meshesTop.Count)
                    {
                        mesh = meshesTop[mi] as JsonObject;
                    }
                    if (mesh == null)
                    {
                        return false;
                    }
                    var targetCount = GetMeshTargetCount(mesh);
                    if (targetCount == 0)
                    {
                        return false;
                    }
                    if (meshNode!["weights"] is not JsonArray)
                    {
                        var baseArr = mesh["weights"] is JsonArray mw ? JsonUtil.ReadNumberArray(mw)! : Fill(targetCount, 0.5);
                        meshNode["weights"] = JsonUtil.ToArray(baseArr);
                    }
                    var srcArr = (JsonArray)meshNode["weights"]!;
                    var nextWeights = new double[targetCount];
                    for (var k = 0; k < targetCount; k++)
                    {
                        var num = k < srcArr.Count && JsonUtil.TryGetNumber(srcArr[k], out var nv) ? (double?)nv : null;
                        nextWeights[k] = num != null && !double.IsNaN(num.Value) && !double.IsInfinity(num.Value) ? num.Value : 0.0;
                    }
                    meshNode["weights"] = JsonUtil.ToArray(nextWeights);
                    current = meshNode["weights"];
                }
                else if (meshIndex != null)
                {
                    var mesh = meshesTop != null && meshIndex.Value >= 0 && meshIndex.Value < meshesTop.Count ? meshesTop[meshIndex.Value] as JsonObject : null;
                    if (mesh == null)
                    {
                        return false;
                    }
                    var targetCount = GetMeshTargetCount(mesh);
                    if (targetCount == 0)
                    {
                        return false;
                    }
                    if (mesh["weights"] is not JsonArray)
                    {
                        mesh["weights"] = JsonUtil.ToArray(Fill(targetCount, 0.5));
                    }
                    var srcArr = (JsonArray)mesh["weights"]!;
                    var nextWeights = new double[targetCount];
                    for (var k = 0; k < targetCount; k++)
                    {
                        var num = k < srcArr.Count && JsonUtil.TryGetNumber(srcArr[k], out var nv) ? (double?)nv : null;
                        nextWeights[k] = num != null && !double.IsNaN(num.Value) && !double.IsInfinity(num.Value) ? num.Value : 0.0;
                    }
                    mesh["weights"] = JsonUtil.ToArray(nextWeights);
                    current = mesh["weights"];
                }
                else
                {
                    return false;
                }
            }
            else
            {
                if (JsonUtil.IsDigits(token.TrimStart('-')))
                {
                    var index = int.Parse(token);
                    if (current is not JsonArray)
                    {
                        var freshArr = new JsonArray();
                        AssignIntoParent(parent, parentKey, freshArr);
                        current = freshArr;
                    }
                    var curArr = (JsonArray)current!;
                    if (isLast)
                    {
                        while (curArr.Count <= index)
                        {
                            curArr.Add(null);
                        }
                        curArr[index] = ToJsonValue(value);
                    }
                    else
                    {
                        while (curArr.Count <= index)
                        {
                            curArr.Add(null);
                        }
                        if (curArr[index] == null)
                        {
                            curArr[index] = new JsonObject();
                        }
                        parent = curArr;
                        parentKey = index;
                        current = curArr[index];
                        if (nodesTop != null && index >= 0 && index < nodesTop.Count && ReferenceEquals(current, nodesTop[index]))
                        {
                            nodeIndex = index;
                        }
                        if (meshesTop != null && index >= 0 && index < meshesTop.Count && ReferenceEquals(current, meshesTop[index]))
                        {
                            meshIndex = index;
                        }
                    }
                }
                else
                {
                    if (current is not JsonObject)
                    {
                        var freshObj = new JsonObject();
                        AssignIntoParent(parent, parentKey, freshObj);
                        current = freshObj;
                    }
                    var curObj = (JsonObject)current!;
                    if (isLast)
                    {
                        curObj[token] = ToJsonValue(value);
                    }
                    else
                    {
                        if (!curObj.ContainsKey(token) || curObj[token] == null)
                        {
                            curObj[token] = nextIsIndex ? new JsonArray() : new JsonObject();
                        }
                        parent = curObj;
                        parentKey = token;
                        current = curObj[token];
                    }
                }
            }
        }
        return true;
    }

    private static void AssignIntoParent(JsonNode? parent, object? parentKey, JsonNode value)
    {
        if (parent is JsonArray parentArr && parentKey is int idx)
        {
            parentArr[idx] = value;
        }
        else if (parent is JsonObject parentObj && parentKey is string key)
        {
            parentObj[key] = value;
        }
    }

    // Builds the JsonNode form of a plain CLR value (bool/double/double[]/
    // string) for assignment into the tree.
    private static JsonNode? ToJsonValue(object? value)
    {
        return value switch
        {
            null => null,
            bool b => JsonValue.Create(b),
            double d => JsonValue.Create(d),
            int i => JsonValue.Create((double)i),
            string s => JsonValue.Create(s),
            double[] arr => JsonUtil.ToArray(arr),
            _ => null
        };
    }

    // JS-like Number-to-String conversion for an int-kind pointer template
    // param's substituted value — see pointer.py's `_js_like_str` doc
    // comment for the full rationale (an int-typed value that happens to
    // arrive as a whole-number FLOAT must stringify WITHOUT a trailing
    // ".0", or every downstream digit-only pointer-token check silently
    // breaks). `value` here is always a `double` (this backend's pointer
    // template int params are always fed as doubles — see Engine.cs) or a
    // `string`/`bool`, mirroring the Python oracle's dynamic dispatch.
    private static string JsLikeStr(object v)
    {
        if (v is bool b)
        {
            return b ? "true" : "false";
        }
        if (v is double d)
        {
            if (double.IsNaN(d))
            {
                return "NaN";
            }
            if (double.IsPositiveInfinity(d))
            {
                return "Infinity";
            }
            if (double.IsNegativeInfinity(d))
            {
                return "-Infinity";
            }
            if (d == Math.Truncate(d) && Math.Abs(d) < 1e16)
            {
                return ((long)d).ToString();
            }
            return d.ToString("R", System.Globalization.CultureInfo.InvariantCulture);
        }
        return v?.ToString() ?? "";
    }

    // Substitutes evaluated template parameters into a
    // "/nodes/[nodeIndex]/mesh"-style pointer template. Returns null on
    // failure. `args` values are `double` (int-kind params) or `string`
    // (ref-kind params).
    private static string? BuildEffectivePointer(string pointer, IReadOnlyDictionary<string, object> args)
    {
        var segments = pointer.Split('/');
        var outParts = new List<string>();
        foreach (var segment in segments)
        {
            if (segment.Length > 2 && segment[0] == '[' && segment[^1] == ']')
            {
                var key = DecodeToken(segment[1..^1]);
                if (args.TryGetValue(key, out var v) && v != null)
                {
                    outParts.Add(JsLikeStr(v));
                }
                else
                {
                    outParts.Add("0");
                }
                continue;
            }
            if (segment.Length > 2 && segment[0] == '{' && segment[^1] == '}')
            {
                var key = DecodeToken(segment[1..^1]);
                var raw = args.TryGetValue(key, out var rv) ? rv : null;
                var refStr = raw?.ToString() ?? "";
                if (refStr.Length == 0)
                {
                    return null;
                }
                if (refStr.StartsWith("delay:") || refStr.StartsWith("event:"))
                {
                    outParts.Add(refStr);
                    continue;
                }
                var slash = refStr.LastIndexOf('/');
                if (slash < 0)
                {
                    return null;
                }
                var prefix = refStr[..slash];
                var idx = refStr[(slash + 1)..];
                if (string.Join("/", outParts) != prefix || !JsonUtil.IsDigits(idx))
                {
                    return null;
                }
                outParts.Add(idx);
                continue;
            }
            outParts.Add(segment);
        }
        return string.Join("/", outParts);
    }

    public readonly struct PtrParam
    {
        public readonly string Name;
        public readonly bool IsRef; // false = int-kind
        public PtrParam(string name, bool isRef)
        {
            Name = name;
            IsRef = isRef;
        }
    }

    public static List<PtrParam> ExtractPointerParams(string pointer)
    {
        var result = new List<PtrParam>();
        foreach (var segment in pointer.Split('/'))
        {
            if (segment.Length > 2 && segment[0] == '[' && segment[^1] == ']')
            {
                result.Add(new PtrParam(DecodeToken(segment[1..^1]), false));
            }
            else if (segment.Length > 2 && segment[0] == '{' && segment[^1] == '}')
            {
                result.Add(new PtrParam(DecodeToken(segment[1..^1]), true));
            }
        }
        return result;
    }

    private static readonly Dictionary<string, int> ValueTypeLengths = new()
    {
        ["float2"] = 2, ["float3"] = 3, ["float4"] = 4, ["float2x2"] = 4, ["float3x3"] = 9, ["float4x4"] = 16
    };

    private static bool ValueMatchesType(object? value, string t)
    {
        if (t == "bool")
        {
            return value is bool;
        }
        if (t == "int")
        {
            return value is double d && !double.IsNaN(d) && !double.IsInfinity(d) && Math.Floor(d) == d;
        }
        if (t == "float")
        {
            return value is double d2 && !double.IsNaN(d2) && !double.IsInfinity(d2);
        }
        if (t == "ref")
        {
            return value is string;
        }
        if (ValueTypeLengths.TryGetValue(t, out var expected))
        {
            if (value is not double[] arr || arr.Length != expected)
            {
                return false;
            }
            foreach (var x in arr)
            {
                if (double.IsNaN(x) || double.IsInfinity(x))
                {
                    return false;
                }
            }
            return true;
        }
        return false;
    }

    // Spec "Custom Variable Types": NaN for every float component, false, 0,
    // empty reference (kernel defaultValue).
    public static object DefaultRaw(string t)
    {
        return t switch
        {
            "bool" => false,
            "int" => 0.0,
            "float" => double.NaN,
            "float2" => Fill(2, double.NaN),
            "float3" => Fill(3, double.NaN),
            "float4" => Fill(4, double.NaN),
            "float2x2" => Fill(4, double.NaN),
            "float3x3" => Fill(9, double.NaN),
            "float4x4" => Fill(16, double.NaN),
            "ref" => "",
            _ => 0.0
        };
    }

    // Extensions this runtime implements; used by the asset/extensions/
    // {name}/enabled capability pointer (KHR_interactivity S4.2.1).
    private static readonly HashSet<string> SupportedExtensions = new()
    {
        "KHR_interactivity", "KHR_node_visibility", "KHR_node_selectability",
        "KHR_node_hoverability", "KHR_animation_pointer", "KHR_lights_punctual"
    };

    // Runtime limits reported through /extensions/KHR_interactivity/limits/* (S4.2.2).
    private static readonly Dictionary<string, int> RuntimeLimits = new()
    {
        ["maxActiveAnimations"] = 32, ["maxActiveDelays"] = 64,
        ["maxActivePropertyInterpolations"] = 64, ["maxActiveVariableInterpolations"] = 64
    };

    private static readonly HashSet<string> AnimProps = new() { "isPlaying", "minTime", "maxTime", "playhead", "virtualPlayhead" };

    private static readonly System.Text.RegularExpressions.Regex ExtEnabledRe =
        new(@"^/extensions/KHR_interactivity/asset/extensions/([^/]+)/enabled$");
    private static readonly System.Text.RegularExpressions.Regex LimitRe =
        new(@"^/extensions/KHR_interactivity/limits/([^/]+)$");
    private static readonly System.Text.RegularExpressions.Regex AnimRe =
        new(@"^/animations/(\d+)/extensions/KHR_interactivity/(.+)$");
    private static readonly System.Text.RegularExpressions.Regex DelayRefRe =
        new(@"^/extensions/KHR_interactivity/delays/\{[^}]+\}$");
    private static readonly System.Text.RegularExpressions.Regex EventRefRe =
        new(@"^/extensions/KHR_interactivity/events/\{[^}]+\}$");

    private const string CameraPrefix = "/extensions/KHR_interactivity/activeCamera/";

    private static readonly System.Text.RegularExpressions.Regex CameraProjRe =
        new(@"^(perspective|orthographic)/(\w+)$");

    // kernel readActiveCameraPointer: null when `resolved` is not an
    // activeCamera pointer.
    private static (string Type, double[] Value)? ReadActiveCameraPointer(PointerHost host, string resolved)
    {
        if (!resolved.StartsWith(CameraPrefix))
        {
            return null;
        }
        var path = resolved[CameraPrefix.Length..];
        if (path == "position")
        {
            return ("float3", host.ActiveCameraPosition != null ? (double[])host.ActiveCameraPosition.Clone() : Fill(3, double.NaN));
        }
        if (path == "rotation")
        {
            return ("float4", host.ActiveCameraRotation != null ? (double[])host.ActiveCameraRotation.Clone() : Fill(4, double.NaN));
        }
        var m = CameraProjRe.Match(path);
        if (!m.Success)
        {
            return null;
        }
        var kind = m.Groups[1].Value;
        var prop = m.Groups[2].Value;
        var allowed = kind == "perspective" ? new[] { "aspectRatio", "yfov", "znear", "zfar" } : new[] { "xmag", "ymag", "znear", "zfar" };
        var pi = Array.IndexOf(allowed, prop);
        if (pi < 0)
        {
            return null;
        }
        var proj = host.ActiveCameraProjection;
        if (proj == null || proj.Type != kind)
        {
            return ("float", new[] { double.NaN });
        }
        return ("float", new[] { proj.Values[pi] });
    }

    // kernel pointer-write.ts isReadOnlyPointer.
    private static bool IsReadOnlyPointer(string resolved)
    {
        if (resolved.Contains("/extensions/KHR_interactivity/"))
        {
            return true;
        }
        if (ObjectModel21.Core21PointerInfo(resolved) is { ReadOnly: true })
        {
            return true;
        }
        var tokens = resolved.Split('/', StringSplitOptions.RemoveEmptyEntries);
        var last = tokens.Length > 0 ? tokens[^1] : "";
        return last.EndsWith(".length") || last == "globalMatrix";
    }

    // kernel pointer-write.ts propertyAcceptsSignature.
    private static bool PropertyAcceptsSignature(object? current, string signature)
    {
        switch (current)
        {
            case bool:
                return signature == "bool";
            case double:
                return signature == "int" || signature == "float";
            case double[] arr:
                return arr.Length switch
                {
                    2 => signature == "float2",
                    3 => signature == "float3",
                    4 => signature == "float4" || signature == "float2x2",
                    9 => signature == "float3x3",
                    16 => signature == "float4x4",
                    _ => false
                };
            default:
                return false;
        }
    }

    private static readonly HashSet<string> OptionalParentTokens = new() { "pbrMetallicRoughness", "weights", "translation", "rotation", "scale", "extras" };

    // kernel pointer-write.ts canWritePointer.
    private static bool CanWritePointer(JsonNode? gltf, string resolved, string signature, IReadOnlyDictionary<string, OmEntry>? omExt = null)
    {
        if (IsReadOnlyPointer(resolved))
        {
            return false;
        }
        // glTF 2.1 core pointers: strict declared type, must resolve (gated/missing => invalid).
        var core21 = ObjectModel21.Core21PointerInfo(resolved);
        if (core21 != null)
        {
            return ResolvePointerValue(gltf, resolved).IsValid && core21.Value.Type == signature;
        }
        // Object Model table (kernel object-model-table.ts): the pointer must
        // match a template, address existing array elements, be mutable and
        // have exactly the configured type. `extras` pointers use the generic walk.
        if (gltf != null && !IsExtrasPointer(resolved))
        {
            var entry = ResolveObjectModelEntry(gltf, resolved, omExt);
            if (entry == null || entry.Access != "rw" || entry.Type != signature)
            {
                return false;
            }
        }
        // ObjectModel.adoc: with a static `matrix`, a node's rotation and scale pointers are undefined.
        var trsMatch = System.Text.RegularExpressions.Regex.Match(resolved, @"^/nodes/(\d+)/(rotation|scale)$");
        if (trsMatch.Success && gltf is JsonObject trsRoot && trsRoot["nodes"] is JsonArray trsNodes
            && int.TryParse(trsMatch.Groups[1].Value, out var trsIdx) && trsIdx < trsNodes.Count && HasStaticMatrix(trsNodes[trsIdx]))
        {
            return false;
        }
        var raw = resolved.Split('/', StringSplitOptions.RemoveEmptyEntries);
        for (var k = 1; k < raw.Length; k++)
        {
            var prefix = "/" + string.Join("/", raw, 0, k);
            var optional = OptionalParentTokens.Contains(raw[k - 1]) || raw[k - 1] == "extensions" || (k >= 2 && raw[k - 2] == "extensions");
            if (!ResolvePointerValue(gltf, prefix).IsValid && !optional)
            {
                return false;
            }
        }
        var current = ResolvePointerValue(gltf, resolved);
        if (current.IsValid && !PropertyAcceptsSignature(current.Value, signature))
        {
            return false;
        }
        return true;
    }

    private static PtrResult? ResolveVirtualPointer(PointerHost host, string resolved, string t)
    {
        var cam = ReadActiveCameraPointer(host, resolved);
        if (cam != null)
        {
            // Always valid (NaN components when no camera / other projection kind).
            var (camType, camValue) = cam.Value;
            if (t != camType)
            {
                return new PtrResult(DefaultRaw(t), false);
            }
            return new PtrResult(camType == "float" ? camValue[0] : camValue, true);
        }
        if (resolved is "/extensions/KHR_interactivity/asset/majorVersion" or "/extensions/KHR_interactivity/asset/minorVersion")
        {
            if (t != "int")
            {
                return new PtrResult(DefaultRaw(t), false);
            }
            // Engine-supported glTF version for this asset: min(asset.version, 2.1) per the spec.
            var (verMajor, verMinor) = ObjectModel21.AssetCapabilityVersion(host.Gltf);
            return new PtrResult(resolved.EndsWith("majorVersion") ? (double)verMajor : (double)verMinor, true);
        }
        var m = ExtEnabledRe.Match(resolved);
        if (m.Success)
        {
            if (t != "bool")
            {
                return new PtrResult(DefaultRaw(t), false);
            }
            var name = m.Groups[1].Value;
            var used = (host.Gltf as JsonObject)?["extensionsUsed"] as JsonArray;
            var isUsed = false;
            if (used != null)
            {
                foreach (var u in used)
                {
                    if (JsonUtil.AsString(u) == name)
                    {
                        isUsed = true;
                        break;
                    }
                }
            }
            var enabled = SupportedExtensions.Contains(name) && (name == "KHR_interactivity" || isUsed);
            // Spec "Asset Capabilities": the virtual asset/extensions/<name>
            // object only exists for used+supported extensions.
            if (!enabled)
            {
                return new PtrResult(DefaultRaw(t), false);
            }
            return new PtrResult(true, true);
        }
        m = LimitRe.Match(resolved);
        if (m.Success)
        {
            if (!RuntimeLimits.TryGetValue(m.Groups[1].Value, out var limit) || t != "int")
            {
                return new PtrResult(DefaultRaw(t), false);
            }
            return new PtrResult((double)limit, true);
        }
        m = AnimRe.Match(resolved);
        if (m.Success && AnimProps.Contains(m.Groups[2].Value))
        {
            var index = int.Parse(m.Groups[1].Value);
            var prop = m.Groups[2].Value;
            var animations = (host.Gltf as JsonObject)?["animations"] as JsonArray;
            var animation = animations != null && index >= 0 && index < animations.Count ? animations[index] : null;
            if (animation == null)
            {
                return new PtrResult(DefaultRaw(t), false);
            }
            if (prop == "isPlaying")
            {
                if (t != "bool")
                {
                    return new PtrResult(DefaultRaw(t), false);
                }
                return new PtrResult(host.IsAnimationPlaying?.Invoke(index) ?? false, true);
            }
            if (t != "float")
            {
                return new PtrResult(DefaultRaw(t), false);
            }
            if (prop == "minTime" || prop == "maxTime")
            {
                var (min, max) = Animation.GetAnimationTimeRange(host.Gltf, index);
                return new PtrResult(prop == "minTime" ? min : max, true);
            }
            var state = host.GetAnimationPlayhead?.Invoke(index) ?? (0.0, 0.0);
            return new PtrResult(prop == "playhead" ? state.Playhead : state.VirtualPlayhead, true);
        }
        return null;
    }

    public static PtrResult PtrGet(PointerHost host, string pointer, IReadOnlyDictionary<string, object> args, string t)
    {
        if (host.Gltf == null)
        {
            return new PtrResult(DefaultRaw(t), false);
        }
        var parms = ExtractPointerParams(pointer);
        foreach (var p in parms)
        {
            if (!p.IsRef)
            {
                if (!args.TryGetValue(p.Name, out var raw) || raw is not double num || double.IsNaN(num) || double.IsInfinity(num) || num < 0)
                {
                    return new PtrResult(DefaultRaw(t), false);
                }
            }
        }
        if (DelayRefRe.IsMatch(pointer))
        {
            var refVal = args.Count > 0 ? (FirstArgValue(args)?.ToString() ?? "") : "";
            if (t == "ref" && (host.IsDelayActive?.Invoke(refVal) ?? false))
            {
                return new PtrResult(refVal, true);
            }
            return new PtrResult(DefaultRaw(t), false);
        }
        if (EventRefRe.IsMatch(pointer))
        {
            var refVal = args.Count > 0 ? (FirstArgValue(args)?.ToString() ?? "") : "";
            if (t == "ref" && refVal.StartsWith("event:"))
            {
                return new PtrResult(refVal, true);
            }
            return new PtrResult(DefaultRaw(t), false);
        }
        var resolved = BuildEffectivePointer(pointer, args);
        if (resolved == null)
        {
            return new PtrResult(DefaultRaw(t), false);
        }
        var virt = ResolveVirtualPointer(host, resolved, t);
        if (virt != null)
        {
            return virt.Value;
        }
        var core21 = ObjectModel21.ResolveCore21Pointer(host.Gltf, resolved);
        if (core21 != null)
        {
            if (!core21.IsValid || core21.Type != t)
            {
                return new PtrResult(DefaultRaw(t), false);
            }
            return new PtrResult(core21.Value, true);
        }
        // Object Model table gate (spec pointer/get step 4).
        if (!GateObjectModelGet(host.Gltf, resolved, t, out var omExtras, host.OmExtensions))
        {
            return new PtrResult(DefaultRaw(t), false);
        }
        if (t == "ref")
        {
            return omExtras ? ResolvePointerRef(host.Gltf, resolved) : ResolveOmRef(host.Gltf, resolved);
        }
        var result = ResolvePointerValue(host.Gltf, resolved);
        if (!result.IsValid || !ValueMatchesType(result.Value, t))
        {
            return new PtrResult(DefaultRaw(t), false);
        }
        return new PtrResult(result.Value, true);
    }

    private static object? FirstArgValue(IReadOnlyDictionary<string, object> args)
    {
        foreach (var kv in args)
        {
            return kv.Value;
        }
        return null;
    }

    public static bool PtrSet(PointerHost host, string pointer, IReadOnlyDictionary<string, object> args, string t, object value)
    {
        if (host.Gltf == null)
        {
            return false;
        }
        if (!ValueMatchesType(value, t))
        {
            return false;
        }
        var parms = ExtractPointerParams(pointer);
        foreach (var p in parms)
        {
            if (!p.IsRef)
            {
                if (!args.TryGetValue(p.Name, out var raw) || raw is not double num || double.IsNaN(num) || double.IsInfinity(num) || num < 0)
                {
                    return false;
                }
            }
            else
            {
                if (!args.TryGetValue(p.Name, out var s) || s is not string str || str.Length == 0)
                {
                    return false;
                }
            }
        }
        var resolved = BuildEffectivePointer(pointer, args);
        if (resolved == null)
        {
            return false;
        }
        // Spec pointer/set step 4 (kernel pointer-write.ts).
        if (!CanWritePointer(host.Gltf, resolved, t, host.OmExtensions))
        {
            return false;
        }
        var ok = SetPointerValue(host.Gltf, resolved, value);
        if (ok)
        {
            host.KillPointerInterp?.Invoke(resolved);
            host.OnPointerSet?.Invoke(resolved, value);
        }
        return ok;
    }

    // Writes an already-resolved (no template substitution needed) pointer
    // path straight into the document — used by the scheduler's setPointer
    // effect.
    public static bool WritePointerRaw(JsonNode? gltf, string resolvedPointer, object value) => SetPointerValue(gltf, resolvedPointer, value);

    public readonly struct PtrInterpPrep
    {
        public readonly string Resolved;
        public readonly double[] StartValue;
        public PtrInterpPrep(string resolved, double[] startValue)
        {
            Resolved = resolved;
            StartValue = startValue;
        }
    }

    // Resolves + validates a pointer/interpolate target. Returns null on failure.
    public static PtrInterpPrep? PtrInterpPrepare(PointerHost host, string pointer, IReadOnlyDictionary<string, object> args, string t)
    {
        if (host.Gltf == null)
        {
            return null;
        }
        var parms = ExtractPointerParams(pointer);
        foreach (var p in parms)
        {
            if (!p.IsRef)
            {
                if (!args.TryGetValue(p.Name, out var raw) || raw is not double num || double.IsNaN(num) || double.IsInfinity(num) || num < 0)
                {
                    return null;
                }
            }
            else
            {
                if (!args.TryGetValue(p.Name, out var s) || s is not string str || str.Length == 0)
                {
                    return null;
                }
            }
        }
        var resolved = BuildEffectivePointer(pointer, args);
        if (resolved == null)
        {
            return null;
        }
        var result = ResolvePointerValue(host.Gltf, resolved);
        if (!result.IsValid || !ValueMatchesType(result.Value, t) || IsReadOnlyPointer(resolved) || !CanWritePointer(host.Gltf, resolved, t, host.OmExtensions))
        {
            return null;
        }
        double[] startValue = result.Value switch
        {
            double[] arr => arr,
            double d => new[] { d },
            bool b => new[] { b ? 1.0 : 0.0 },
            _ => new double[] { 0.0 }
        };
        return new PtrInterpPrep(resolved, startValue);
    }
}
