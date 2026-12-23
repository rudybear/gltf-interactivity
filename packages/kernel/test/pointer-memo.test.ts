// Pointer-string memoization (src/pointer-memo.ts, docs/design/
// pointer-string-memo.md). Two things are pinned here:
//   1. the memoized helpers return exactly what the un-memoized string code
//      returned (reference copies of the pre-memo code live in this file);
//   2. canWritePointer caches NOTHING about the asset or the Object Model
//      registry: with every memo warm, its verdict still follows the glTF
//      JSON and the registry as they are at the moment of the call.
import { beforeEach, describe, expect, it } from "vitest";
import {
  POINTER_MEMO_LIMIT,
  ObjectModelRegistry,
  canWritePointer,
  clearPointerMemos,
  core21PointerInfo,
  decodedPointerTokens,
  isExtrasPointer,
  isReadOnlyPointer,
  memoizeByString,
  omShape,
  parsePointerTemplate,
  pointerMemoSize,
  pointerTemplateParams,
  pointerTokens,
  resolveCore21Pointer
} from "../src/index.js";

// ---- reference copies of the code as it was before memoization ------------
const refTokens = (p: string) => p.split("/").filter(Boolean);
const refDecoded = (p: string) => refTokens(p).map((t) => t.replace(/~1/g, "/").replace(/~0/g, "~"));
const refShape = (p: string) => "/" + refDecoded(p).map((t) => (/^\d+$/.test(t) ? "#" : t)).join("/");
const refIsExtras = (p: string) => refDecoded(p).includes("extras");
function refIsReadOnly(p: string): boolean {
  if (p.includes("/extensions/KHR_interactivity/")) {
    return true;
  }
  if (core21PointerInfo(p)?.readOnly) {
    return true;
  }
  const tokens = refTokens(p);
  const last = tokens[tokens.length - 1] ?? "";
  return last.endsWith(".length") || last === "globalMatrix";
}

// A deliberately small pointer reader: plain JSON walk with TRS defaults.
// canWritePointer only needs `{ value, isValid }` from it.
function reader(doc: any) {
  return (pointer: string) => {
    const core = resolveCore21Pointer(doc, pointer);
    if (core) {
      return { value: core.value, isValid: core.isValid };
    }
    let cur: any = doc;
    for (const token of refDecoded(pointer)) {
      if (cur === undefined || cur === null) {
        return { value: undefined, isValid: false };
      }
      cur = cur[token];
    }
    return { value: cur, isValid: cur !== undefined };
  };
}
const can = (doc: any, pointer: string, sig: string, registry?: ObjectModelRegistry) => canWritePointer(pointer, sig, reader(doc), doc, registry);

const POINTERS = [
  "",
  "/",
  "//nodes//0/translation",
  "/nodes/0/translation",
  "/nodes/0/rotation",
  "/nodes/0/scale",
  "/nodes/12/rotation",
  "/nodes/0/weights/1",
  "/nodes/0/weights.length",
  "/nodes/0/globalMatrix",
  "/nodes/0/matrix",
  "/nodes/0/visible",
  "/nodes/0/extensions/KHR_node_visibility/visible",
  "/nodes/0/extras/a~1b/c~0d",
  "/nodes/0/extras/~01",
  "/materials/0/emissiveStrength",
  "/materials/0/pbrMetallicRoughness/baseColorFactor",
  "/materials/3/pbrMetallicRoughness/baseColorFactor",
  "/extensions/KHR_interactivity/activeCamera/position",
  "/extensions/KHR_lights_punctual/lights/0/intensity",
  "/extensions/EXT_test/items/0/level",
  "/shapes.length",
  "/shapes/0/box/size",
  "/files/0",
  "/animations/0/extensions/KHR_interactivity/playhead",
  "/nodes/[i]/translation",
  "/nodes/{ref}/translation",
  "/scene",
  "/nodes.length"
];
const SIGNATURES = ["bool", "int", "float", "float2", "float3", "float4", "float4x4", "ref"];

beforeEach(() => clearPointerMemos());

describe("memoizeByString", () => {
  it("computes once per key, and a hit returns the identical value", () => {
    let calls = 0;
    const memo = memoizeByString((k) => {
      calls += 1;
      return Object.freeze({ k });
    });
    const a = memo("x");
    expect(memo("x")).toBe(a);
    expect(memo("y")).not.toBe(a);
    expect(calls).toBe(2);
    expect(memo.size).toBe(2);
  });

  it("caches falsy results (false, null, empty string) too", () => {
    let calls = 0;
    const memo = memoizeByString<boolean | null | string>((k) => {
      calls += 1;
      return k === "f" ? false : k === "n" ? null : "";
    });
    for (let i = 0; i < 3; i += 1) {
      expect(memo("f")).toBe(false);
      expect(memo("n")).toBe(null);
      expect(memo("e")).toBe("");
    }
    expect(calls).toBe(3);
  });

  it("never holds more than `limit` entries and stays correct past it", () => {
    const memo = memoizeByString((k) => k.length, 8);
    for (let i = 0; i < 100; i += 1) {
      expect(memo("k".repeat(i))).toBe(i);
      expect(memo.size).toBeLessThanOrEqual(8);
    }
    expect(memo("kkk")).toBe(3);
  });

  it("clearPointerMemos empties every memo", () => {
    pointerTokens("/nodes/0/translation");
    omShape("/nodes/0/translation");
    expect(pointerMemoSize()).toBeGreaterThan(0);
    clearPointerMemos();
    expect(pointerMemoSize()).toBe(0);
  });
});

describe("memoized string helpers equal the un-memoized reference", () => {
  it("tokens, decoded tokens, shape, extras and read-only flags (cold, warm and after a clear)", () => {
    for (let round = 0; round < 3; round += 1) {
      for (const p of POINTERS) {
        expect([...pointerTokens(p)], p).toEqual(refTokens(p));
        expect([...decodedPointerTokens(p)], p).toEqual(refDecoded(p));
        expect(omShape(p), p).toBe(refShape(p));
        expect(isExtrasPointer(p), p).toBe(refIsExtras(p));
        expect(isReadOnlyPointer(p), p).toBe(refIsReadOnly(p));
      }
      if (round === 1) {
        clearPointerMemos();
      }
    }
  });

  it("cached token arrays are frozen: a mutation throws instead of corrupting later calls", () => {
    const tokens = pointerTokens("/nodes/0/translation") as string[];
    expect(() => tokens.push("x")).toThrow(TypeError);
    expect(() => {
      tokens[0] = "meshes";
    }).toThrow(TypeError);
    expect([...pointerTokens("/nodes/0/translation")]).toEqual(["nodes", "0", "translation"]);
    const decoded = decodedPointerTokens("/a~1b") as string[];
    expect(() => decoded.pop()).toThrow(TypeError);
  });

  it("pointerTemplateParams equals parsePointerTemplate; the public parser still returns fresh mutable arrays", () => {
    for (const p of [...POINTERS, "/a/[x~1y]/{r~0s}/[]/{}"]) {
      expect(pointerTemplateParams(p).map((x) => ({ ...x })), p).toEqual(parsePointerTemplate(p));
    }
    const fresh = parsePointerTemplate("/nodes/[i]/translation");
    fresh.push({ name: "extra", kind: "int" });
    fresh[0].name = "changed";
    expect(parsePointerTemplate("/nodes/[i]/translation")).toEqual([{ name: "i", kind: "int" }]);
    expect(pointerTemplateParams("/nodes/[i]/translation")).toEqual([{ name: "i", kind: "int" }]);
    const shared = pointerTemplateParams("/nodes/[i]/translation") as Array<{ name: string; kind: string }>;
    expect(() => shared.push({ name: "x", kind: "int" })).toThrow(TypeError);
    expect(() => {
      shared[0].name = "y";
    }).toThrow(TypeError);
  });

  it("core21PointerInfo still returns a fresh object per call (callers may not share state through it)", () => {
    const a = core21PointerInfo("/nodes/0/visible");
    const b = core21PointerInfo("/nodes/0/visible");
    expect(a).toEqual({ type: "bool", readOnly: false, gated: true });
    expect(a).not.toBe(b);
  });
});

describe("canWritePointer: nothing about the asset is cached", () => {
  const doc = () => ({
    asset: { version: "2.0" },
    nodes: [{ translation: [0, 0, 0], rotation: [0, 0, 0, 1] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1] } }]
  }) as any;

  it("cold and warm verdicts agree for every pointer x signature", () => {
    const d = doc();
    const registry = new ObjectModelRegistry([{ template: "/extensions/EXT_test/items/{}/level", type: "float", access: "rw", extension: "EXT_test" }]);
    d.extensions = { EXT_test: { items: [{ level: 1 }] } };
    const sweep = () => POINTERS.flatMap((p) => SIGNATURES.map((s) => `${p}|${s}|${can(d, p, s, registry)}`));
    const cold = sweep();
    const warm = sweep();
    clearPointerMemos();
    expect(warm).toEqual(cold);
    expect(sweep()).toEqual(cold);
    // sanity: the sweep is not all-false
    expect(cold).toContain("/nodes/0/translation|float3|true");
    expect(cold).toContain("/extensions/EXT_test/items/0/level|float|true");
    expect(cold).toContain("/nodes/0/globalMatrix|float4x4|false");
  });

  it("a node removed after warm-up makes the write invalid; restoring it makes it valid again", () => {
    const d = doc();
    for (let i = 0; i < 3; i += 1) {
      expect(can(d, "/nodes/0/translation", "float3")).toBe(true);
    }
    const saved = d.nodes;
    d.nodes = [];
    expect(can(d, "/nodes/0/translation", "float3")).toBe(false);
    delete d.nodes;
    expect(can(d, "/nodes/0/translation", "float3")).toBe(false);
    d.nodes = saved;
    expect(can(d, "/nodes/0/translation", "float3")).toBe(true);
  });

  it("an array that grows makes a previously out-of-range index valid", () => {
    const d = doc();
    expect(can(d, "/nodes/1/translation", "float3")).toBe(false);
    expect(can(d, "/nodes/1/translation", "float3")).toBe(false);
    d.nodes.push({});
    expect(can(d, "/nodes/1/translation", "float3")).toBe(true);
    d.nodes.pop();
    expect(can(d, "/nodes/1/translation", "float3")).toBe(false);
  });

  it("a static matrix added to / removed from the node flips rotation and scale, never translation", () => {
    const d = doc();
    expect(can(d, "/nodes/0/rotation", "float4")).toBe(true);
    expect(can(d, "/nodes/0/scale", "float3")).toBe(true);
    d.nodes[0].matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    expect(can(d, "/nodes/0/rotation", "float4")).toBe(false);
    expect(can(d, "/nodes/0/scale", "float3")).toBe(false);
    expect(can(d, "/nodes/0/translation", "float3")).toBe(true);
    delete d.nodes[0].matrix;
    expect(can(d, "/nodes/0/rotation", "float4")).toBe(true);
    expect(can(d, "/nodes/0/scale", "float3")).toBe(true);
  });

  it("the current value's shape is re-read on every call", () => {
    const d = doc();
    expect(can(d, "/nodes/0/translation", "float3")).toBe(true);
    d.nodes[0].translation = [0, 0];
    expect(can(d, "/nodes/0/translation", "float3")).toBe(false);
    d.nodes[0].translation = [1, 2, 3];
    expect(can(d, "/nodes/0/translation", "float3")).toBe(true);
    // extras are typed by what is there now
    d.nodes[0].extras = { k: 1 };
    expect(can(d, "/nodes/0/extras/k", "float")).toBe(true);
    expect(can(d, "/nodes/0/extras/k", "bool")).toBe(false);
    d.nodes[0].extras.k = true;
    expect(can(d, "/nodes/0/extras/k", "float")).toBe(false);
    expect(can(d, "/nodes/0/extras/k", "bool")).toBe(true);
  });

  it("the glTF 2.1 gate (asset.minVersion) is re-read on every call", () => {
    const d = doc();
    expect(can(d, "/nodes/0/visible", "bool")).toBe(false);
    expect(can(d, "/nodes/0/visible", "bool")).toBe(false);
    d.asset.minVersion = "2.1";
    expect(can(d, "/nodes/0/visible", "bool")).toBe(true);
    expect(can(d, "/nodes/0/visible", "float")).toBe(false);
    delete d.asset.minVersion;
    expect(can(d, "/nodes/0/visible", "bool")).toBe(false);
  });

  it("two documents never share a verdict for the same pointer text", () => {
    const a = doc();
    const b = { nodes: [] } as any;
    for (let i = 0; i < 3; i += 1) {
      expect(can(a, "/nodes/0/translation", "float3")).toBe(true);
      expect(can(b, "/nodes/0/translation", "float3")).toBe(false);
    }
  });

  it("stays correct when more distinct pointers are used than the memo holds", () => {
    const d = { nodes: Array.from({ length: 8 }, () => ({})) } as any;
    const n = POINTER_MEMO_LIMIT + 500;
    let valid = 0;
    for (let i = 0; i < n; i += 1) {
      const ok = can(d, `/nodes/${i}/translation`, "float3");
      expect(ok).toBe(i < 8);
      valid += ok ? 1 : 0;
    }
    expect(valid).toBe(8);
    for (let i = 0; i < 8; i += 1) {
      expect(can(d, `/nodes/${i}/translation`, "float3")).toBe(true);
    }
    expect(pointerTokens.size).toBeLessThanOrEqual(POINTER_MEMO_LIMIT);
  });
});

describe("canWritePointer: nothing about the Object Model registry is cached", () => {
  const P = "/extensions/EXT_test/items/0/level";
  const doc = () => ({ extensions: { EXT_test: { items: [{ level: 1 }] } } }) as any;
  const row = (type: "float" | "int", access: "rw" | "ro") => [{ template: "/extensions/EXT_test/items/{}/level", type, access, extension: "EXT_test" }];

  it("register -> valid, unregister -> invalid, register again -> valid", () => {
    const d = doc();
    const registry = new ObjectModelRegistry();
    expect(can(d, P, "float", registry)).toBe(false);
    expect(can(d, P, "float", registry)).toBe(false);
    const undo = registry.register(row("float", "rw"));
    expect(can(d, P, "float", registry)).toBe(true);
    expect(can(d, P, "float", registry)).toBe(true);
    undo();
    expect(can(d, P, "float", registry)).toBe(false);
    registry.register(row("float", "rw"));
    expect(can(d, P, "float", registry)).toBe(true);
    expect(registry.unregister("EXT_test")).toBe(1);
    expect(can(d, P, "float", registry)).toBe(false);
    registry.register(row("float", "rw"));
    registry.clear();
    expect(can(d, P, "float", registry)).toBe(false);
  });

  it("a row re-registered read-only or with another type is honoured immediately", () => {
    const d = doc();
    const registry = new ObjectModelRegistry(row("float", "rw"));
    expect(can(d, P, "float", registry)).toBe(true);
    registry.unregister("EXT_test");
    registry.register(row("float", "ro"));
    expect(can(d, P, "float", registry)).toBe(false);
    registry.unregister("EXT_test");
    registry.register(row("int", "rw"));
    expect(can(d, P, "float", registry)).toBe(false);
    expect(can(d, P, "int", registry)).toBe(true);
  });

  it("two registries never share a verdict for the same pointer text", () => {
    const d = doc();
    const withRow = new ObjectModelRegistry(row("float", "rw"));
    const empty = new ObjectModelRegistry();
    for (let i = 0; i < 3; i += 1) {
      expect(can(d, P, "float", withRow)).toBe(true);
      expect(can(d, P, "float", empty)).toBe(false);
    }
  });
});
