import { describe, expect, it } from "vitest";
import { createEngine } from "../src/engine.js";

// Mirrors packages/runtime/src/interpreter.ts's `runtime.randomState` LCG
// (same multiplier/increment/modulus, same default seed 123456789) to
// compute the expected sequence independently of engine.ts's own
// implementation.
function lcgSequence(seed: number, n: number): number[] {
  let state = seed;
  const out: number[] = [];
  for (let i = 0; i < n; i += 1) {
    state = (1664525 * state + 1013904223) >>> 0;
    out.push(state / 0xffffffff);
  }
  return out;
}

describe("createEngine RNG parity", () => {
  it("rt.random() draws the interpreter's default-seeded LCG sequence", () => {
    const draws: number[] = [];
    const factory = createEngine((rt) => {
      rt.onStart(() => {
        draws.push(rt.random(), rt.random(), rt.random());
      });
    });
    factory().start();
    expect(draws).toEqual(lcgSequence(123456789, 3));
  });

  it("a non-default seed produces a different (but still deterministic) sequence", () => {
    const draws: number[] = [];
    const factory = createEngine((rt) => {
      rt.onStart(() => {
        draws.push(rt.random(), rt.random());
      });
    });
    factory({ seed: 42 }).start();
    expect(draws).toEqual(lcgSequence(42, 2));
    expect(draws).not.toEqual(lcgSequence(123456789, 2));
  });

  it("two engine instances from the same factory each get their own fresh RNG state", () => {
    const factory = createEngine((rt) => {
      rt.onStart(() => {
        rt.setVar(0, rt.random());
      });
      rt.vars([{ type: "float", initial: 0 }]);
    });
    const a = factory();
    const b = factory();
    a.start();
    b.start();
    expect(a.getVariableByIndex(0)).toEqual(b.getVariableByIndex(0));
  });
});

// DOM-less coverage for the KHR_node_selectability/hoverability additions
// (EngineBuilder.onSelect/onHoverIn/onHoverOut + EngineInteractive.fireSelect/
// fireHoverIn/fireHoverOut) — proves the compiled engine's ancestor-chain
// bubbling and stopPropagation short-circuit without needing a browser or
// emit-ts, mirroring packages/runtime/test/host.test.ts's identical scenario
// against the interpreter so both engines' behavior is checked to agree.
// See apps/viewer's engine-host.ts for how the real viewer wires this up;
// this is the "DOM-less engine-path unit test" fallback the task report
// documents in place of a working headless-Chrome smoke run on this sandbox
// (no /dev/dri render-node group membership -> WebGPU forced onto a
// software path that can obtain a device but can't sustain the canvas
// swap-chain — see scripts/render-verify.mjs's header comment).
describe("createEngine KHR_node_selectability bubbling", () => {
  // root(0) -> mid(1) -> leaf(2): a plain 3-level chain with no gltf.nodes
  // beyond what computeNodeParents needs (children arrays).
  const gltf = { nodes: [{ children: [1] }, { children: [2] }, {}] };

  it("fires handlers deepest-first and stops bubbling once a stopPropagation handler fires", () => {
    const fired: number[] = [];
    const factory = createEngine((rt) => {
      rt.onSelect(0, false, () => fired.push(0));
      rt.onSelect(1, true, () => fired.push(1)); // stopPropagation: true
      rt.onSelect(2, false, () => fired.push(2));
    });
    const engine = factory({ gltf });
    engine.fireSelect(2, [1, 2, 3]);
    // node2 (the hit node) fires first, then node1 (whose handler stops
    // propagation) — node0's handler must NOT fire.
    expect(fired).toEqual([2, 1]);
  });

  it("rt.stopPropagation (event/stopPropagation node semantics) stops bubbling to ancestors; without it all fire deepest-first", () => {
    for (const immediate of [false, true]) {
      const fired: number[] = [];
      const factory = createEngine((rt) => {
        rt.onSelect(0, false, () => fired.push(0));
        rt.onSelect(1, false, () => {
          fired.push(1);
          rt.stopPropagation("event:onSelect", immediate);
        });
        rt.onSelect(2, false, () => fired.push(2));
      });
      factory({ gltf }).fireSelect(2, [1, 2, 3]);
      expect(fired).toEqual([2, 1]);
    }
    const all: number[] = [];
    createEngine((rt) => {
      rt.onSelect(0, false, () => all.push(0));
      rt.onSelect(1, false, () => all.push(1));
      rt.onSelect(2, false, () => all.push(2));
    })({ gltf }).fireSelect(2, [1, 2, 3]);
    expect(all).toEqual([2, 1, 0]);
  });

  it("stopImmediate skips remaining handlers of the same level; plain stop does not", () => {
    for (const [immediate, expected] of [[false, ["a", "b"]], [true, ["a"]]] as const) {
      const fired: string[] = [];
      const factory = createEngine((rt) => {
        rt.onSelect(2, false, () => {
          fired.push("a");
          rt.stopPropagation("event:onSelect", immediate);
        });
        rt.onSelect(2, false, () => fired.push("b"));
      });
      factory({ gltf }).fireSelect(2, [0, 0, 0]);
      expect(fired).toEqual(expected);
    }
  });

  it("passes the hit node's selectedNode/selectionPoint/selectionRayOrigin to every bubbled handler", () => {
    const seen: unknown[] = [];
    const factory = createEngine((rt) => {
      rt.onSelect(0, false, (params) => seen.push(params));
      rt.onSelect(2, false, (params) => seen.push(params));
    });
    const engine = factory({ gltf });
    engine.fireSelect(2, [1, 2, 3], [4, 5, 6], 7);
    expect(seen).toEqual([
      { selectedNode: "/nodes/2", controllerIndex: 7, selectionPoint: [1, 2, 3], selectionRayOrigin: [4, 5, 6] },
      { selectedNode: "/nodes/2", controllerIndex: 7, selectionPoint: [1, 2, 3], selectionRayOrigin: [4, 5, 6] }
    ]);
  });

  it("is a no-op for a negative nodeIndex (mirrors host.ts's setSelection guard)", () => {
    const fired: number[] = [];
    const factory = createEngine((rt) => {
      rt.onSelect(0, false, () => fired.push(0));
    });
    factory({ gltf }).fireSelect(-1, [0, 0, 0]);
    expect(fired).toEqual([]);
  });
});

describe("createEngine KHR_node_hoverability transitions", () => {
  // root(0) -> mid(1) -> {leafA(2), leafB(3)}: two leaves sharing root+mid as
  // ancestors, so moving hover from one leaf to the other must NOT re-fire
  // onHoverIn/onHoverOut on the shared ancestors (root, mid).
  const gltf = { nodes: [{ children: [1] }, { children: [2, 3] }, {}, {}] };

  it("fires onHoverIn up the whole chain on the first hover, then only the non-shared part on a move to a sibling leaf", () => {
    const inFired: number[] = [];
    const outFired: number[] = [];
    const factory = createEngine((rt) => {
      for (const node of [0, 1, 2, 3]) {
        rt.onHoverIn(node, () => inFired.push(node));
        rt.onHoverOut(node, () => outFired.push(node));
      }
    });
    const engine = factory({ gltf });

    engine.fireHoverIn(2, [0, 0, 0]);
    expect(inFired.slice().sort()).toEqual([0, 1, 2]);
    expect(outFired).toEqual([]);

    inFired.length = 0;
    engine.fireHoverIn(3, [0, 0, 0]);
    // Only leafA (2) — the part of the old chain not shared with the new
    // one — gets onHoverOut; root(0)/mid(1) stay "hovered" throughout.
    expect(outFired).toEqual([2]);
    // Only leafB (3) — the part of the new chain not shared with the old
    // one — gets onHoverIn; root(0)/mid(1) don't re-fire.
    expect(inFired).toEqual([3]);
  });

  it("fireHoverOut clears the current hover exactly like fireHoverIn(-1)", () => {
    const inFired: number[] = [];
    const outFired: number[] = [];
    const factory = createEngine((rt) => {
      rt.onHoverIn(2, () => inFired.push(2));
      rt.onHoverOut(2, () => outFired.push(2));
    });
    const engine = factory({ gltf });
    engine.fireHoverIn(2, [0, 0, 0]);
    expect(inFired).toEqual([2]);
    engine.fireHoverOut(2);
    expect(outFired).toEqual([2]);
  });

  it("re-hovering the already-hovered node is a no-op (mirrors host.ts's setHover early-return)", () => {
    const inFired: number[] = [];
    const factory = createEngine((rt) => {
      rt.onHoverIn(2, () => inFired.push(2));
    });
    const engine = factory({ gltf });
    engine.fireHoverIn(2, [0, 0, 0]);
    engine.fireHoverIn(2, [0, 0, 0]);
    expect(inFired).toEqual([2]);
  });
});

describe("createEngine variable indexing", () => {
  it("getVariableByIndex reflects declaration order and returns a kernel Value", () => {
    const factory = createEngine((rt) => {
      rt.vars([
        { type: "int", initial: 7 },
        { type: "bool", initial: true },
        { type: "float3", initial: [1, 2, 3] }
      ]);
    });
    const engine = factory();
    expect(engine.variableCount).toBe(3);
    expect(engine.getVariableByIndex(0)).toEqual({ type: "int", data: [7] });
    expect(engine.getVariableByIndex(1)).toEqual({ type: "bool", data: [true] });
    expect(engine.getVariableByIndex(2)).toEqual({ type: "float3", data: [1, 2, 3] });
  });
});

// Task #10: KHR_interactivity spec's interpolation-kill semantics, wired into
// this compiled engine's two variable/set entry points (the `V.<name>`
// property setter emit-ts's "setVar" case lowers every compiled
// variable/set to, and the index-based `rt.setVar` used by hand-authored
// fixtures/tests) and its pointer/set entry point (`rt.ptrSet`, via
// pointer.ts's PointerHost.killPointerInterp hook). Companion to
// packages/kernel/test/scheduler.test.ts (same three rules at the kernel
// scheduler API level) and packages/runtime/test/interpolation-kill.test.ts
// (the interpreter equivalent) — all three engines are expected to agree.
describe("createEngine interpolation-kill semantics (task #10)", () => {
  it("the `V.<name>` setter kills an in-flight variable/interpolate for that variable (spec variable/set step 2a)", () => {
    const factory = createEngine((rt) => {
      const V = rt.vars({ v0: { type: "float", initial: 0 }, v1: { type: "float", initial: 0 } });
      rt.onStart(() => {
        rt.varInterp(0, 10, 1, [0, 0], [1, 1], false, () => {
          V.v1 = 1;
        });
        const slot = rt.delayState();
        rt.setDelay(slot, 0.3, () => {
          V.v0 = 999;
        });
      });
    });
    const engine = factory();
    engine.start();
    engine.advance(0.3);
    expect(engine.getVariableByIndex(0)).toEqual({ type: "float", data: [999] });
    engine.advance(0.5);
    engine.advance(0.5);
    expect(engine.getVariableByIndex(0)).toEqual({ type: "float", data: [999] });
    expect(engine.getVariableByIndex(1)).toEqual({ type: "float", data: [0] });
  });

  it("rt.setVar (index-based) kills an in-flight variable/interpolate for that variable (spec variable/set step 2a)", () => {
    const factory = createEngine((rt) => {
      rt.vars([{ type: "float", initial: 0 }, { type: "float", initial: 0 }]);
      rt.onStart(() => {
        rt.varInterp(0, 10, 1, [0, 0], [1, 1], false, () => {
          rt.setVar(1, 1);
        });
        const slot = rt.delayState();
        rt.setDelay(slot, 0.3, () => {
          rt.setVar(0, 999);
        });
      });
    });
    const engine = factory();
    engine.start();
    engine.advance(0.3);
    expect(engine.getVariableByIndex(0)).toEqual({ type: "float", data: [999] });
    engine.advance(1.0);
    expect(engine.getVariableByIndex(0)).toEqual({ type: "float", data: [999] });
    expect(engine.getVariableByIndex(1)).toEqual({ type: "float", data: [0] });
  });

  it("varInterp for an already-interpolating variable replaces the old entry — only the new one's done fires (spec variable/interpolate step 5)", () => {
    const factory = createEngine((rt) => {
      const V = rt.vars({ v0: { type: "float", initial: 0 }, v1: { type: "float", initial: 0 } });
      rt.onStart(() => {
        rt.varInterp(0, 10, 1, [0, 0], [1, 1], false, () => {
          V.v1 = 1;
        });
        rt.varInterp(0, 20, 1, [0, 0], [1, 1], false, () => {
          V.v1 = 2;
        });
      });
    });
    const engine = factory();
    engine.start();
    engine.advance(1.0);
    engine.advance(0.1);
    expect(engine.getVariableByIndex(0)).toEqual({ type: "float", data: [20] });
    expect(engine.getVariableByIndex(1)).toEqual({ type: "float", data: [2] });
  });

  it("rt.ptrSet kills an in-flight ptrInterp for the same effective pointer (spec pointer/set step 5)", () => {
    const writes: Array<{ pointer: string; value: unknown }> = [];
    const factory = createEngine((rt) => {
      const V = rt.vars({ v0: { type: "float", initial: 0 } });
      rt.onStart(() => {
        rt.ptrInterp("/nodes/0/translation", "float3", [10, 10, 10], 1, [0, 0], [1, 1], () => {
          V.v0 = 1;
        });
        const slot = rt.delayState();
        rt.setDelay(slot, 0.3, () => {
          rt.ptrSet("/nodes/0/translation", "float3", [999, 999, 999]);
        });
      });
    });
    const engine = factory({ gltf: { nodes: [{}] }, onPointerSet: (pointer, value) => writes.push({ pointer, value }) });
    engine.start();
    engine.advance(0.3);
    expect(writes[writes.length - 1]).toEqual({ pointer: "/nodes/0/translation", value: [999, 999, 999] });
    engine.advance(0.5);
    engine.advance(0.5);
    expect(writes[writes.length - 1]).toEqual({ pointer: "/nodes/0/translation", value: [999, 999, 999] });
    expect(engine.getVariableByIndex(0)).toEqual({ type: "float", data: [0] });
  });

  it("an interpolation's own per-tick writes never self-kill: varInterp ticked to completion in small steps fires done exactly once", () => {
    const factory = createEngine((rt) => {
      const V = rt.vars({ v0: { type: "float", initial: 0 }, v1: { type: "float", initial: 0 } });
      rt.onStart(() => {
        rt.varInterp(0, 10, 1, [0, 0], [1, 1], false, () => {
          V.v1 = 1;
        });
      });
    });
    const engine = factory();
    engine.start();
    engine.advance(0.25);
    engine.advance(0.25);
    engine.advance(0.25);
    expect(engine.getVariableByIndex(1)).toEqual({ type: "float", data: [0] });
    const midValue = (engine.getVariableByIndex(0).data as number[])[0];
    expect(midValue).toBeGreaterThan(0);
    expect(midValue).toBeLessThan(10);
    engine.advance(0.25);
    expect(engine.getVariableByIndex(0)).toEqual({ type: "float", data: [10] });
    expect(engine.getVariableByIndex(1)).toEqual({ type: "float", data: [1] });
  });

  it("an interpolation's own per-tick writes never self-kill: ptrInterp ticked to completion in small steps fires done exactly once", () => {
    const writes: Array<{ pointer: string; value: unknown }> = [];
    const factory = createEngine((rt) => {
      const V = rt.vars({ v0: { type: "float", initial: 0 } });
      rt.onStart(() => {
        rt.ptrInterp("/nodes/0/translation", "float3", [10, 10, 10], 1, [0, 0], [1, 1], () => {
          V.v0 = 1;
        });
      });
    });
    const engine = factory({ gltf: { nodes: [{}] }, onPointerSet: (pointer, value) => writes.push({ pointer, value }) });
    engine.start();
    engine.advance(0.5);
    engine.advance(0.49);
    expect(engine.getVariableByIndex(0)).toEqual({ type: "float", data: [0] });
    engine.advance(0.01);
    expect(writes[writes.length - 1]).toEqual({ pointer: "/nodes/0/translation", value: [10, 10, 10] });
    expect(engine.getVariableByIndex(0)).toEqual({ type: "float", data: [1] });
  });
});

describe("createEngine setActiveCamera", () => {
  const A = "/extensions/KHR_interactivity/activeCamera/";
  function setup() {
    const reads: Array<{ pos: number[]; q: number[]; yfov: number; ymag: number }> = [];
    const factory = createEngine((rt) => {
      rt.onTick(() => {
        reads.push({
          pos: rt.ptrGet(`${A}position`, "float3").value as number[],
          q: rt.ptrGet(`${A}rotation`, "float4").value as number[],
          yfov: rt.ptrGet(`${A}perspective/yfov`, "float").value as number,
          ymag: rt.ptrGet(`${A}orthographic/ymag`, "float").value as number
        });
      });
    });
    return { reads, engine: factory({ gltf: {} }) };
  }

  it("reads NaN before any camera is set", () => {
    const { reads, engine } = setup();
    engine.start();
    engine.advance(0.1);
    const r = reads[reads.length - 1];
    expect(r.pos.every(Number.isNaN)).toBe(true);
    expect(r.yfov).toBeNaN();
  });

  it("updates between ticks, copies inputs, and NaNs absent projection parts", () => {
    const { reads, engine } = setup();
    engine.start();
    const pos: [number, number, number] = [1, 2, 3];
    const proj = { type: "perspective" as const, aspectRatio: 2, yfov: 0.5, znear: 0.1, zfar: 10 };
    engine.setActiveCamera(pos, [0, 0, 0, 1], proj);
    pos[0] = 99;
    proj.yfov = 9;
    engine.advance(0.1);
    let r = reads[reads.length - 1];
    expect(r.pos).toEqual([1, 2, 3]);
    expect(r.q).toEqual([0, 0, 0, 1]);
    expect(r.yfov).toBe(0.5);
    expect(r.ymag).toBeNaN();
    engine.setActiveCamera([4, 5, 6], [0, 1, 0, 0]);
    engine.advance(0.1);
    r = reads[reads.length - 1];
    expect(r.pos).toEqual([4, 5, 6]);
    expect(r.yfov).toBeNaN();
    engine.setActiveCamera([4, 5, 6], [0, 1, 0, 0], { type: "orthographic", xmag: 1, ymag: 3, znear: 0, zfar: 1 });
    engine.advance(0.1);
    expect(reads[reads.length - 1].ymag).toBe(3);
  });
});

describe("createEngine objectModelExtensions (instance-scoped extension Object Model templates)", () => {
  const rows = [
    { template: "/extensions/KHR_audio_emitter/sources/{}/playing", type: "bool" as const, access: "rw" as const, extension: "KHR_audio_emitter" },
    { template: "/extensions/KHR_audio_emitter/emitters/{}/gain", type: "float" as const, access: "rw" as const, extension: "KHR_audio_emitter" },
    { template: "/extensions/KHR_audio_emitter/emitters.length", type: "int" as const, access: "ro" as const, extension: "KHR_audio_emitter" }
  ];
  const doc = () => ({ extensions: { KHR_audio_emitter: { emitters: [{ gain: 1 }], sources: [{}] } } });
  function probe(objectModelExtensions?: typeof rows) {
    const out: Record<string, unknown> = {};
    const writes: string[] = [];
    const factory = createEngine((rt) => {
      rt.onStart(() => {
        out.playing = rt.ptrSet("/extensions/KHR_audio_emitter/sources/0/playing", "bool", true);
        out.gain = rt.ptrSet("/extensions/KHR_audio_emitter/emitters/0/gain", "float", 0.25);
        out.gainWrongType = rt.ptrSet("/extensions/KHR_audio_emitter/emitters/0/gain", "float3", [0, 0, 0]);
        out.lengthSet = rt.ptrSet("/extensions/KHR_audio_emitter/emitters.length", "int", 4);
        out.unknown = rt.ptrSet("/extensions/KHR_audio_emitter/sources/0/unknown", "bool", true);
        out.gainRead = rt.ptrGet("/extensions/KHR_audio_emitter/emitters/0/gain", "float");
        out.lengthRead = rt.ptrGet("/extensions/KHR_audio_emitter/emitters.length", "int");
      });
    });
    factory({ gltf: doc(), objectModelExtensions, onPointerSet: (p) => writes.push(p) }).start();
    return { out, writes };
  }

  it("registered pointers get/set, type-check and honour read-only", () => {
    const { out, writes } = probe(rows);
    expect(out).toMatchObject({ playing: true, gain: true, gainWrongType: false, lengthSet: false, unknown: false });
    expect(out.gainRead).toEqual({ value: 0.25, isValid: true });
    expect(out.lengthRead).toEqual({ value: 1, isValid: true });
    expect(writes).toEqual(["/extensions/KHR_audio_emitter/sources/0/playing", "/extensions/KHR_audio_emitter/emitters/0/gain"]);
  });

  it("without the option the same pointers are invalid, and registrations never leak between engines", () => {
    const withRows = probe(rows);
    const without = probe();
    expect(withRows.writes).toHaveLength(2);
    expect(without.writes).toEqual([]);
    expect(without.out).toMatchObject({ playing: false, gain: false });
    expect((without.out.gainRead as { isValid: boolean }).isValid).toBe(false);
  });
});

// Spec deviations found by the gltf-cts conformance suite (same rules as
// packages/runtime/test/spec-deviations.test.ts, for the compiled engine).
describe("createEngine Object Model deviations", () => {
  function read(gltf: unknown, pointer: string, type: "int" | "float3", args?: Record<string, unknown>) {
    let out: { value: unknown; isValid: boolean } | undefined;
    const factory = createEngine((rt) => {
      rt.onStart(() => {
        out = args ? rt.ptrGet(pointer, args, type) : rt.ptrGet(pointer, type);
      });
    });
    factory({ gltf }).start();
    return out;
  }

  it("`*.length` of an absent array is valid and 0", () => {
    const gltf = { nodes: [{ children: [1] }, {}] };
    for (const pointer of ["/skins.length", "/animations.length", "/cameras.length", "/materials.length", "/meshes.length", "/scenes.length", "/nodes/1/children.length"]) {
      expect(read(gltf, pointer, "int")).toEqual({ value: 0, isValid: true });
    }
    expect(read(gltf, "/nodes.length", "int")).toEqual({ value: 2, isValid: true });
    expect(read(gltf, "/nodes/9/children.length", "int")?.isValid).toBe(false);
  });

  it("a matrix-only node reads translation from the matrix; rotation and scale are undefined", () => {
    const matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 3, 4, 5, 1];
    const gltf = { nodes: [{ matrix }] };
    expect(read(gltf, "/nodes/0/translation", "float3")).toEqual({ value: [3, 4, 5], isValid: true });
    expect(read(gltf, "/nodes/0/rotation", "float3")?.isValid).toBe(false);
    expect(read(gltf, "/nodes/0/scale", "float3")?.isValid).toBe(false);
    expect(read({ nodes: [{}] }, "/nodes/0/translation", "float3")).toEqual({ value: [0, 0, 0], isValid: true });
  });

  it("writing translation of a matrix-only node updates the matrix; rotation / scale writes fail", () => {
    const matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 3, 4, 5, 1];
    let result: unknown;
    const factory = createEngine((rt) => {
      rt.onStart(() => {
        const t = rt.ptrSet("/nodes/0/translation", "float3", [7, 8, 9]);
        const r = rt.ptrSet("/nodes/0/rotation", "float4", [0, 0, 0, 1]);
        const s = rt.ptrSet("/nodes/0/scale", "float3", [1, 1, 1]);
        result = { t, r, s, back: rt.ptrGet("/nodes/0/translation", "float3") };
      });
    });
    factory({ gltf: { nodes: [{ matrix }] } }).start();
    expect(result).toEqual({ t: true, r: false, s: false, back: { value: [7, 8, 9], isValid: true } });
  });

  it("template parameter ids are JSON-pointer escaped (~1 = /, ~0 = ~)", () => {
    const gltf = { nodes: [{}, { translation: [1, 2, 3] }] };
    expect(read(gltf, "/nodes/[my~1index]/translation", "float3", { "my/index": 1 })).toEqual({ value: [1, 2, 3], isValid: true });
    expect(read(gltf, "/nodes/[a~0b]/translation", "float3", { "a~b": 1 })).toEqual({ value: [1, 2, 3], isValid: true });
  });

  it("ptrInterp on a float KHR_texture_transform rotation is linear (0 -> 1 is 0.5 at t=0.5), not slerped", () => {
    const writes: Array<{ pointer: string; value: unknown }> = [];
    const ptr = "/materials/0/pbrMetallicRoughness/baseColorTexture/extensions/KHR_texture_transform/rotation";
    const factory = createEngine((rt) => {
      rt.onStart(() => {
        rt.ptrInterp(ptr, "float", 1, 1, [0, 0], [1, 1], () => {});
      });
    });
    const gltf = { materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0, extensions: { KHR_texture_transform: { rotation: 0 } } } } }] };
    const engine = factory({ gltf, onPointerSet: (pointer, value) => writes.push({ pointer, value }) });
    engine.start();
    engine.advance(0.5);
    const v = writes[writes.length - 1].value as number | number[];
    expect(Array.isArray(v) ? v[0] : v).toBeCloseTo(0.5, 6);
  });
});
