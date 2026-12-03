// Spec-pinning regression test: the kernel op registry (packages/kernel/src/
// registry.ts) must equal the KHR_interactivity specification, operation by
// operation. The table below is transcribed MECHANICALLY from the spec's
// operation tables (KhronosGroup/glTF @895b1e2,
// extensions/2.0/Khronos/KHR_interactivity/Specification.adoc); `line` is the
// spec line of the operation table(s). Placeholders use the registry's
// generic letters, which mirror the spec's own (spec L418):
//   N = `floatN`, M = `floatNxN`, F = "`floatN` or `floatNxN`", T = any type.
// Ops that the spec defines in several tables (int/bool variants of the float
// op, the three math/transform tables, ...) list one overload per table.
//
// If this test fails the registry has DRIFTED from the spec (or the spec was
// re-pinned): fix registry.ts, never loosen the table without a spec citation.
// Extension-provided ops (KHR_node_selectability / KHR_node_hoverability) are
// pinned separately from their own READMEs below.
import { describe, expect, it } from "vitest";
import { OP_REGISTRY, type OpSpec } from "../src/index.js";

type SpecOp = {
  line: number;
  lines?: number[];
  // "<inputs> -> <outputs>", sockets as "name:type", in spec order.
  overloads: string[];
  config?: string[]; // "name:type"
  inputFlows?: string[];
  outputFlows?: string[];
  dynamicValues?: boolean; // value sockets derived from config/declaration (<case>, <custom>, <parameter>, ...)
  dynamicOutputFlows?: boolean;
  dynamicInputFlows?: boolean;
};

const SPEC: Record<string, SpecOp> = {
  "math/E": { line: 428, overloads: [" -> value:float"] },
  "math/Pi": { line: 436, overloads: [" -> value:float"] },
  "math/Tau": { line: 444, overloads: [" -> value:float"] },
  "math/Inf": { line: 452, overloads: [" -> value:float"] },
  "math/NaN": { line: 466, overloads: [" -> value:float"] },
  "math/abs": { line: 480, lines: [480, 2462], overloads: ["a:F -> value:F","a:int -> value:int"] },
  "math/sign": { line: 497, lines: [497, 2488], overloads: ["a:F -> value:F","a:int -> value:int"] },
  "math/trunc": { line: 514, overloads: ["a:F -> value:F"] },
  "math/floor": { line: 529, overloads: ["a:F -> value:F"] },
  "math/ceil": { line: 544, overloads: ["a:F -> value:F"] },
  "math/round": { line: 559, overloads: ["a:F -> value:F"] },
  "math/fract": { line: 586, overloads: ["a:F -> value:F"] },
  "math/neg": { line: 599, lines: [599, 2503], overloads: ["a:F -> value:F","a:int -> value:int"] },
  "math/add": { line: 612, lines: [612, 2526], overloads: ["a:F, b:F -> value:F","a:int, b:int -> value:int"] },
  "math/sub": { line: 627, lines: [627, 2555], overloads: ["a:F, b:F -> value:F","a:int, b:int -> value:int"] },
  "math/mul": { line: 642, lines: [642, 2584], overloads: ["a:F, b:F -> value:F","a:int, b:int -> value:int"] },
  "math/div": { line: 665, lines: [665, 2615], overloads: ["a:F, b:F -> value:F","a:int, b:int -> value:int"] },
  "math/rem": { line: 680, lines: [680, 2648], overloads: ["a:F, b:F -> value:F","a:int, b:int -> value:int"] },
  "math/min": { line: 709, lines: [709, 2673], overloads: ["a:F, b:F -> value:F","a:int, b:int -> value:int"] },
  "math/max": { line: 736, lines: [736, 2685], overloads: ["a:F, b:F -> value:F","a:int, b:int -> value:int"] },
  "math/clamp": { line: 763, lines: [763, 2697], overloads: ["a:F, b:F, c:F -> value:F","a:int, b:int, c:int -> value:int"] },
  "math/saturate": { line: 788, overloads: ["a:F -> value:F"] },
  "math/mix": { line: 803, overloads: ["a:F, b:F, c:F -> value:F"] },
  "math/smoothStep": { line: 820, overloads: ["a:N, b:N, c:N -> value:N"] },
  "math/eq": { line: 863, lines: [863, 2722, 2922], overloads: ["a:F, b:F -> value:bool","a:int, b:int -> value:bool","a:bool, b:bool -> value:bool"] },
  "math/lt": { line: 877, lines: [877, 2734], overloads: ["a:float, b:float -> value:bool","a:int, b:int -> value:bool"] },
  "math/le": { line: 889, lines: [889, 2746], overloads: ["a:float, b:float -> value:bool","a:int, b:int -> value:bool"] },
  "math/gt": { line: 901, lines: [901, 2758], overloads: ["a:float, b:float -> value:bool","a:int, b:int -> value:bool"] },
  "math/ge": { line: 913, lines: [913, 2770], overloads: ["a:float, b:float -> value:bool","a:int, b:int -> value:bool"] },
  "math/isNaN": { line: 927, overloads: ["a:float -> value:bool"] },
  "math/isInf": { line: 938, overloads: ["a:float -> value:bool"] },
  "math/select": { line: 957, overloads: ["condition:bool, a:T, b:T -> value:T"] },
  "math/switch": { line: 972, overloads: ["selection:int, default:T -> value:T"], config: ["cases:int[]"], dynamicValues: true },
  "math/random": { line: 1066, overloads: [" -> value:float"] },
  "math/rad": { line: 1103, overloads: ["a:N -> value:N"] },
  "math/deg": { line: 1114, overloads: ["a:N -> value:N"] },
  "math/sin": { line: 1125, overloads: ["a:N -> value:N"] },
  "math/cos": { line: 1140, overloads: ["a:N -> value:N"] },
  "math/tan": { line: 1155, overloads: ["a:N -> value:N"] },
  "math/asin": { line: 1177, overloads: ["a:N -> value:N"] },
  "math/acos": { line: 1192, overloads: ["a:N -> value:N"] },
  "math/atan": { line: 1207, overloads: ["a:N -> value:N"] },
  "math/atan2": { line: 1228, overloads: ["a:N, b:N -> value:N"] },
  "math/sinh": { line: 1258, overloads: ["a:N -> value:N"] },
  "math/cosh": { line: 1273, overloads: ["a:N -> value:N"] },
  "math/tanh": { line: 1288, overloads: ["a:N -> value:N"] },
  "math/asinh": { line: 1303, overloads: ["a:N -> value:N"] },
  "math/acosh": { line: 1318, overloads: ["a:N -> value:N"] },
  "math/atanh": { line: 1334, overloads: ["a:N -> value:N"] },
  "math/exp": { line: 1356, overloads: ["a:N -> value:N"] },
  "math/log": { line: 1372, overloads: ["a:N -> value:N"] },
  "math/log2": { line: 1389, overloads: ["a:N -> value:N"] },
  "math/log10": { line: 1406, overloads: ["a:N -> value:N"] },
  "math/sqrt": { line: 1423, overloads: ["a:N -> value:N"] },
  "math/cbrt": { line: 1439, overloads: ["a:N -> value:N"] },
  "math/pow": { line: 1454, overloads: ["a:N, b:N -> value:N"] },
  "math/length": { line: 1485, overloads: ["a:N -> value:float"] },
  "math/normalize": { line: 1526, overloads: ["a:N -> value:N, isValid:bool"] },
  "math/dot": { line: 1552, overloads: ["a:N, b:N -> value:float"] },
  "math/cross": { line: 1574, overloads: ["a:float3, b:float3 -> value:float3"] },
  "math/rotate2D": { line: 1588, overloads: ["a:float2, angle:float -> value:float2"] },
  "math/rotate3D": { line: 1612, overloads: ["a:float3, rotation:float4 -> value:float3"] },
  "math/transform": { line: 1656, lines: [1656, 1666, 1676], overloads: ["a:float2, b:float2x2 -> value:float2","a:float3, b:float3x3 -> value:float3","a:float4, b:float4x4 -> value:float4"] },
  "math/slerp": { line: 1688, lines: [1688, 1719], overloads: ["a:float2, b:float2, c:float -> value:float2","a:float3, b:float3, c:float -> value:float3"] },
  "math/transpose": { line: 1755, overloads: ["a:M -> value:M"] },
  "math/determinant": { line: 1770, overloads: ["a:M -> value:float"] },
  "math/inverse": { line: 1783, overloads: ["a:M -> value:M, isValid:bool"] },
  "math/matMul": { line: 1805, overloads: ["a:M, b:M -> value:M"] },
  "math/matCompose": { line: 1829, overloads: ["translation:float3, rotation:float4, scale:float3 -> value:float4x4"] },
  "math/matDecompose": { line: 1884, overloads: ["a:float4x4 -> translation:float3, rotation:float4, scale:float3"] },
  "math/quatConjugate": { line: 1946, overloads: ["a:float4 -> value:float4"] },
  "math/quatMul": { line: 1977, overloads: ["a:float4, b:float4 -> value:float4"] },
  "math/quatAngleBetween": { line: 2006, overloads: ["a:float4, b:float4 -> value:float"] },
  "math/quatFromAxisAngle": { line: 2043, overloads: ["axis:float3, angle:float -> value:float4"] },
  "math/quatToAxisAngle": { line: 2078, overloads: ["a:float4 -> axis:float3, angle:float"] },
  "math/quatFromDirections": { line: 2118, overloads: ["a:float3, b:float3 -> value:float4"] },
  "math/quatFromUpForward": { line: 2164, overloads: ["up:float3, forward:float3 -> value:float4"] },
  "math/quatFromAngles": { line: 2205, overloads: ["x:float, y:float, z:float -> value:float4"], config: ["order:string"] },
  "math/quatSlerp": { line: 2230, overloads: ["a:float4, b:float4, c:float -> value:float4"] },
  "math/combine2": { line: 2282, overloads: ["a:float, b:float -> value:float2"] },
  "math/combine3": { line: 2292, overloads: ["a:float, b:float, c:float -> value:float3"] },
  "math/combine4": { line: 2303, overloads: ["a:float, b:float, c:float, d:float -> value:float4"] },
  "math/combine2x2": { line: 2315, overloads: ["a:float, b:float, c:float, d:float -> value:float2x2"] },
  "math/combine3x3": { line: 2327, overloads: ["a:float, b:float, c:float, d:float, e:float, f:float, g:float, h:float, i:float -> value:float3x3"] },
  "math/combine4x4": { line: 2344, overloads: ["a:float, b:float, c:float, d:float, e:float, f:float, g:float, h:float, i:float, j:float, k:float, l:float, m:float, n:float, o:float, p:float -> value:float4x4"] },
  "math/extract2": { line: 2370, overloads: ["a:float2 -> 0:float, 1:float"] },
  "math/extract3": { line: 2380, overloads: ["a:float3 -> 0:float, 1:float, 2:float"] },
  "math/extract4": { line: 2391, overloads: ["a:float4 -> 0:float, 1:float, 2:float, 3:float"] },
  "math/extract2x2": { line: 2403, overloads: ["a:float2x2 -> 0:float, 1:float, 2:float, 3:float"] },
  "math/extract3x3": { line: 2415, overloads: ["a:float3x3 -> 0:float, 1:float, 2:float, 3:float, 4:float, 5:float, 6:float, 7:float, 8:float"] },
  "math/extract4x4": { line: 2432, overloads: ["a:float4x4 -> 0:float, 1:float, 2:float, 3:float, 4:float, 5:float, 6:float, 7:float, 8:float, 9:float, 10:float, 11:float, 12:float, 13:float, 14:float, 15:float"] },
  "math/not": { line: 2786, lines: [2786, 2934], overloads: ["a:int -> value:int","a:bool -> value:bool"] },
  "math/and": { line: 2797, lines: [2797, 2945], overloads: ["a:int, b:int -> value:int","a:bool, b:bool -> value:bool"] },
  "math/or": { line: 2809, lines: [2809, 2957], overloads: ["a:int, b:int -> value:int","a:bool, b:bool -> value:bool"] },
  "math/xor": { line: 2821, lines: [2821, 2969], overloads: ["a:int, b:int -> value:int","a:bool, b:bool -> value:bool"] },
  "math/asr": { line: 2833, overloads: ["a:int, b:int -> value:int"] },
  "math/lsl": { line: 2847, overloads: ["a:int, b:int -> value:int"] },
  "math/clz": { line: 2861, overloads: ["a:int -> value:int"] },
  "math/ctz": { line: 2884, overloads: ["a:int -> value:int"] },
  "math/popcnt": { line: 2907, overloads: ["a:int -> value:int"] },
  "math/rgbToOkLCh": { line: 2983, overloads: ["r:float, g:float, b:float -> l:float, c:float, h:float"] },
  "math/rgbFromOkLCh": { line: 3046, overloads: ["l:float, c:float, h:float -> r:float, g:float, b:float"] },
  "ref/eq": { line: 3105, overloads: ["a:ref, b:ref -> value:bool"] },
  "type/boolToInt": { line: 3131, overloads: ["a:bool -> value:int"] },
  "type/boolToFloat": { line: 3152, overloads: ["a:bool -> value:float"] },
  "type/intToBool": { line: 3175, overloads: ["a:int -> value:bool"] },
  "type/intToFloat": { line: 3196, overloads: ["a:int -> value:float"] },
  "type/floatToBool": { line: 3219, overloads: ["a:float -> value:bool"] },
  "type/floatToInt": { line: 3240, overloads: ["a:float -> value:int"] },
  "flow/sequence": { line: 3270, overloads: [" -> "], inputFlows: ["in"], outputFlows: [], dynamicOutputFlows: true },
  "flow/branch": { line: 3287, overloads: ["condition:bool -> "], inputFlows: ["in"], outputFlows: ["true","false"] },
  "flow/switch": { line: 3305, overloads: ["selection:int -> "], config: ["cases:int[]"], inputFlows: ["in"], outputFlows: ["default"], dynamicOutputFlows: true },
  "flow/while": { line: 3369, overloads: ["condition:bool -> "], inputFlows: ["in"], outputFlows: ["loopBody","completed"] },
  "flow/for": { line: 3394, overloads: ["startIndex:int, endIndex:int -> index:int"], config: ["initialIndex:int"], inputFlows: ["in"], outputFlows: ["loopBody","completed"] },
  "flow/doN": { line: 3431, overloads: ["n:int -> currentCount:int"], inputFlows: ["in","reset"], outputFlows: ["out"] },
  "flow/multiGate": { line: 3460, overloads: [" -> lastIndex:int"], config: ["isRandom:bool","isLoop:bool"], inputFlows: ["in","reset"], outputFlows: [], dynamicOutputFlows: true },
  "flow/waitAll": { line: 3514, overloads: [" -> remainingInputs:int"], config: ["inputFlows:int"], inputFlows: ["reset"], outputFlows: ["out","completed"], dynamicInputFlows: true },
  "flow/throttle": { line: 3567, overloads: ["duration:float -> lastRemainingTime:float"], inputFlows: ["in","reset"], outputFlows: ["out","err"] },
  "flow/setDelay": { line: 3610, overloads: ["duration:float -> lastDelay:ref"], inputFlows: ["in","cancel"], outputFlows: ["out","err","done"] },
  "flow/cancelDelay": { line: 3658, overloads: ["delay:ref -> "], inputFlows: ["in"], outputFlows: ["out"] },
  "variable/get": { line: 3686, overloads: [" -> value:T"], config: ["variable:int"] },
  "variable/set": { line: 3713, overloads: [" -> "], config: ["variables:int[]"], inputFlows: ["in"], outputFlows: ["out"], dynamicValues: true },
  "variable/interpolate": { line: 3764, overloads: ["value:T, duration:float, p1:float2, p2:float2 -> "], config: ["variable:int","useSlerp:bool"], inputFlows: ["in"], outputFlows: ["out","err","done"] },
  "pointer/get": { line: 4026, overloads: [" -> value:T, isValid:bool"], config: ["pointer:string","type:int"], dynamicValues: true },
  "pointer/set": { line: 4100, overloads: ["value:T -> "], config: ["pointer:string","type:int"], inputFlows: ["in"], outputFlows: ["out","err"], dynamicValues: true },
  "pointer/interpolate": { line: 4168, overloads: ["value:T, duration:float, p1:float2, p2:float2 -> "], config: ["pointer:string","type:int"], inputFlows: ["in"], outputFlows: ["out","err","done"], dynamicValues: true },
  "animation/start": { line: 4284, overloads: ["animation:ref, startTime:float, endTime:float, speed:float -> "], inputFlows: ["in"], outputFlows: ["out","err","done"] },
  "animation/stop": { line: 4403, overloads: ["animation:ref -> "], inputFlows: ["in"], outputFlows: ["out","err"] },
  "animation/stopAt": { line: 4430, overloads: ["animation:ref, stopTime:float -> "], inputFlows: ["in"], outputFlows: ["out","err","done"] },
  "event/onStart": { line: 4466, overloads: [" -> event:ref"], outputFlows: ["out"] },
  "event/onTick": { line: 4483, overloads: [" -> timeSinceStart:float, timeSinceLastTick:float, event:ref"], outputFlows: ["out"] },
  "event/stopPropagation": { line: 4508, overloads: ["stopImmediate:bool, event:ref -> "], inputFlows: ["in"], outputFlows: ["out"] },
  "event/receive": { line: 4554, overloads: [" -> event:ref"], config: ["event:int"], outputFlows: ["out"], dynamicValues: true },
  "event/send": { line: 4597, overloads: [" -> "], config: ["event:int"], inputFlows: ["in"], outputFlows: ["out"], dynamicValues: true },
  "debug/log": { line: 4644, overloads: [" -> "], config: ["severity:int","message:string"], inputFlows: ["in"], outputFlows: ["out"], dynamicValues: true }
};

// Operations defined by OTHER extensions (registry `extension` field).
const EXTENSION_SPEC: Record<string, SpecOp & { extension: string }> = {
  // KHR_node_selectability README L89-L98
  "event/onSelect": {
    extension: "KHR_node_selectability",
    line: 91,
    overloads: [" -> selectedNode:ref, controllerIndex:int, selectionPoint:float3, selectionRayOrigin:float3, event:ref"],
    config: ["nodeIndex:int"],
    outputFlows: ["out"]
  },
  // KHR_node_hoverability README L93-L100, L116-L123
  "event/onHoverIn": {
    extension: "KHR_node_hoverability",
    line: 95,
    overloads: [" -> hoveredNode:ref, controllerIndex:int, event:ref"],
    config: ["nodeIndex:int"],
    outputFlows: ["out"]
  },
  "event/onHoverOut": {
    extension: "KHR_node_hoverability",
    line: 118,
    overloads: [" -> hoveredNode:ref, controllerIndex:int, event:ref"],
    config: ["nodeIndex:int"],
    outputFlows: ["out"]
  }
};

// Default configuration values the spec states in prose.
const SPEC_DEFAULTS: Record<string, Record<string, unknown>> = {
  "math/quatFromAngles": { order: "yxz" }, // L2205
  "math/switch": { cases: [] }, // L972
  "flow/switch": { cases: [] }, // L3305
  "flow/for": { initialIndex: 0 }, // L3394
  "flow/multiGate": { isRandom: false, isLoop: false }, // L3460
  "flow/waitAll": { inputFlows: 0 }, // L3514
  "debug/log": { severity: 0, message: "" } // L4644-L4650
};

// Ops the spec says have NO default configuration (invalid config => graph
// rejected): variable/* (L3686, L3713, L3764), pointer/* (L4026, L4100,
// L4168), event/receive (L4554), event/send (L4597).
const NO_DEFAULT_CONFIG = new Set([
  "variable/get", "variable/set", "variable/interpolate",
  "pointer/get", "pointer/set", "pointer/interpolate",
  "event/receive", "event/send"
]);

function sig(sockets: Array<{ name: string; type: string }>): string {
  return sockets.map((s) => `${s.name}:${s.type}`).join(", ");
}

function registryOverloads(spec: OpSpec): string[] {
  return spec.overloads.map((o) => `${sig(o.inputs)} -> ${sig(o.outputs)}`);
}

describe("registry == KHR_interactivity spec (Specification.adoc @895b1e2)", () => {
  it("defines exactly the spec's operations plus the three extension events", () => {
    const expected = new Set([...Object.keys(SPEC), ...Object.keys(EXTENSION_SPEC)]);
    expect([...OP_REGISTRY.keys()].sort()).toEqual([...expected].sort());
  });

  it("only extension ops carry `extension`; core ops never do", () => {
    for (const [op, spec] of OP_REGISTRY) {
      expect(spec.extension, op).toBe(EXTENSION_SPEC[op]?.extension);
    }
  });

  for (const [op, want] of [...Object.entries(SPEC), ...Object.entries(EXTENSION_SPEC)]) {
    const where = `${op} (spec L${(want.lines ?? [want.line]).join(", L")})`;
    describe(where, () => {
      const spec = OP_REGISTRY.get(op)!;

      it("overloads (socket names, types, order of sockets)", () => {
        expect(spec, "missing from registry").toBeDefined();
        // Overload ORDER is a registry implementation detail; compare as sets.
        expect(registryOverloads(spec).sort()).toEqual([...want.overloads].sort());
      });

      it("configuration names and types", () => {
        const got = (spec.config ?? []).map((c) => `${c.name}:${c.type}`);
        expect(got).toEqual(want.config ?? []);
      });

      it("flow sockets", () => {
        expect(spec.inputFlows ?? (want.dynamicInputFlows ? undefined : [])).toEqual(want.inputFlows ?? (want.dynamicInputFlows ? undefined : []));
        if (want.dynamicOutputFlows && !spec.configSockets) {
          // flow/sequence, flow/multiGate: fully graph-defined output flows.
          expect(spec.outputFlows).toBeUndefined();
        } else {
          expect(spec.outputFlows ?? []).toEqual(want.outputFlows ?? []);
        }
      });

      it("dynamic value/flow sockets are declared via configSockets", () => {
        // flow/switch: its `<case>` output flows come from the `cases` config.
        const dynamic = Boolean(want.dynamicValues || want.dynamicInputFlows || op === "flow/switch");
        expect(spec.configSockets !== undefined).toBe(dynamic);
      });

      it("default configuration", () => {
        for (const field of spec.config ?? []) {
          if (NO_DEFAULT_CONFIG.has(op)) {
            expect(field.required, `${op}.${field.name}`).toBe(true);
          } else if (op in SPEC_DEFAULTS && field.name in SPEC_DEFAULTS[op]) {
            expect(field.required).toBe(false);
            expect(field.default).toEqual(SPEC_DEFAULTS[op][field.name]);
          }
        }
      });
    });
  }

  it("event payload sockets are never hard-coded in the registry (spec L4554-L4635, L5046-L5088)", () => {
    expect(registryOverloads(OP_REGISTRY.get("event/send")!)).toEqual([" -> "]);
    expect(registryOverloads(OP_REGISTRY.get("event/receive")!)).toEqual([" -> event:ref"]);
    expect(OP_REGISTRY.get("event/send")!.configSockets).toBe("eventPayload");
    expect(OP_REGISTRY.get("event/receive")!.configSockets).toBe("eventPayload");
  });
});
