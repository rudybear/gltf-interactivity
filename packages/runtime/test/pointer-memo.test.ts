// Interpreter-level guard for the pointer-string memo (@gltfi/kernel
// pointer-memo.ts, docs/design/pointer-string-memo.md): the memo may only
// hold facts about pointer TEXT. With it warm (the same pointer/set has
// already run several times), every state-dependent outcome must still follow
// the live document, the live Object Model registry and the scheduler:
//   - glTF JSON changed under the runtime  -> out/err follows the change;
//   - Object Model rows registered / unregistered at run time -> follows;
//   - a write that must take `err` takes it, every time, and writes nothing;
//   - pointer/set still kills an in-flight pointer/interpolate;
//   - every successful write still reaches the host, equal values included.
import { describe, expect, it } from "vitest";
// ObjectModelRegistry comes from the runtime's own entry point (not from
// @gltfi/kernel): `pnpm test:dist` re-runs this file against the bundled npm
// build, where the kernel is inlined and has its own class identity.
import { ObjectModelRegistry } from "@gltfi/runtime";
import { advanceTime, createRuntime, executeFlow, type Graph } from "../src/interpreter.js";

const T = { bool: 0, int: 1, float: 2, float3: 3, float4: 4, float2: 5 } as const;
type Sig = keyof typeof T;
const TYPES = [{ signature: "bool" }, { signature: "int" }, { signature: "float" }, { signature: "float3" }, { signature: "float4" }, { signature: "float2" }];

// Every tick: pointer/set(pointer <- value). `out` increments variable 0,
// `err` increments variable 1. Variable 2 feeds an optional `[i]` template
// parameter.
//   0 variable/get v0, 1 math/add (+1), 2 variable/get v1, 3 math/add (+1),
//   4 variable/get v2            (value nodes first: value edges point backward)
//   5 event/onTick -> 6 pointer/set --out--> 7 variable/set v0 = v0 + 1
//                                   --err--> 8 variable/set v1 = v1 + 1
function tickSetGraph(pointer: string, sig: Sig, value: Array<number | boolean>): Graph {
  const values: Record<string, unknown> = { value: { type: T[sig], value } };
  if (pointer.includes("[i]")) {
    values.i = { node: 4, socket: "value" };
  }
  return {
    types: TYPES,
    variables: [{ type: T.int, value: [0] }, { type: T.int, value: [0] }, { type: T.int, value: [0] }],
    declarations: [{ op: "event/onTick" }, { op: "pointer/set" }, { op: "variable/set" }, { op: "variable/get" }, { op: "math/add" }],
    nodes: [
      { declaration: 3, configuration: { variable: { value: [0] } } },
      { declaration: 4, values: { a: { node: 0, socket: "value" }, b: { type: T.int, value: [1] } } },
      { declaration: 3, configuration: { variable: { value: [1] } } },
      { declaration: 4, values: { a: { node: 2, socket: "value" }, b: { type: T.int, value: [1] } } },
      { declaration: 3, configuration: { variable: { value: [2] } } },
      { declaration: 0, flows: { out: { node: 6, socket: "in" } } },
      {
        declaration: 1,
        configuration: { pointer: { value: [pointer] }, type: { value: [T[sig]] } },
        values,
        flows: { out: { node: 7, socket: "in" }, err: { node: 8, socket: "in" } }
      },
      { declaration: 2, configuration: { variables: { value: [0] } }, values: { "0": { node: 1, socket: "value" } } },
      { declaration: 2, configuration: { variables: { value: [1] } }, values: { "1": { node: 3, socket: "value" } } }
    ]
  } as unknown as Graph;
}

function harness(pointer: string, sig: Sig, value: Array<number | boolean>, gltf: unknown, registry?: ObjectModelRegistry) {
  const writes: Array<{ pointer: string; value: unknown }> = [];
  const runtime = createRuntime(tickSetGraph(pointer, sig, value), gltf, {
    objectModelExtensions: registry,
    onPointerSet: (p, v) => void writes.push({ pointer: p, value: v })
  });
  const tick = (n = 1) => {
    for (let i = 0; i < n; i += 1) {
      advanceTime(runtime, 1 / 60);
    }
  };
  const counts = () => ({ out: runtime.variables[0].data[0] as number, err: runtime.variables[1].data[0] as number, writes: writes.length });
  return { runtime, writes, tick, counts };
}

describe("pointer/set with a warm pointer-string memo: glTF JSON mutated under the runtime", () => {
  it("removing the target node switches out -> err, restoring it switches back", () => {
    const h = harness("/nodes/0/translation", "float3", [1, 2, 3], { nodes: [{}] });
    h.tick(5);
    expect(h.counts()).toEqual({ out: 5, err: 0, writes: 5 });
    const saved = h.runtime.gltf.nodes;
    h.runtime.gltf.nodes = [];
    h.tick(3);
    expect(h.counts()).toEqual({ out: 5, err: 3, writes: 5 });
    h.runtime.gltf.nodes = saved;
    h.tick(2);
    expect(h.counts()).toEqual({ out: 7, err: 3, writes: 7 });
    expect(h.runtime.gltf.nodes[0].translation).toEqual([1, 2, 3]);
  });

  it("a static matrix appearing on the node makes its rotation unwritable; removing it restores the write", () => {
    const h = harness("/nodes/0/rotation", "float4", [0, 0, 0, 1], { nodes: [{}] });
    h.tick(4);
    expect(h.counts()).toEqual({ out: 4, err: 0, writes: 4 });
    h.runtime.gltf.nodes[0].matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    h.tick(4);
    expect(h.counts()).toEqual({ out: 4, err: 4, writes: 4 });
    delete h.runtime.gltf.nodes[0].matrix;
    h.tick(1);
    expect(h.counts()).toEqual({ out: 5, err: 4, writes: 5 });
  });

  it("the current value's shape is re-checked: a malformed value turns the write into err", () => {
    const h = harness("/nodes/0/scale", "float3", [2, 2, 2], { nodes: [{ scale: [1, 1, 1] }] });
    h.tick(3);
    expect(h.counts()).toEqual({ out: 3, err: 0, writes: 3 });
    h.runtime.gltf.nodes[0].scale = [1, 1];
    h.tick(2);
    expect(h.counts()).toEqual({ out: 3, err: 2, writes: 3 });
    expect(h.runtime.gltf.nodes[0].scale).toEqual([1, 1]);
  });

  it("an array that grows at run time makes a previously invalid index writable", () => {
    const h = harness("/nodes/1/translation", "float3", [4, 5, 6], { nodes: [{}] });
    h.tick(3);
    expect(h.counts()).toEqual({ out: 0, err: 3, writes: 0 });
    h.runtime.gltf.nodes.push({});
    h.tick(3);
    expect(h.counts()).toEqual({ out: 3, err: 3, writes: 3 });
  });

  it("the glTF 2.1 gate is re-read: /nodes/0/visible follows asset.minVersion", () => {
    const h = harness("/nodes/0/visible", "bool", [false], { asset: { version: "2.0" }, nodes: [{}] });
    h.tick(3);
    expect(h.counts()).toEqual({ out: 0, err: 3, writes: 0 });
    h.runtime.gltf.asset.minVersion = "2.1";
    h.tick(2);
    expect(h.counts()).toEqual({ out: 2, err: 3, writes: 2 });
  });

  it("two runtimes writing the same pointer text keep their own verdicts", () => {
    const a = harness("/nodes/0/translation", "float3", [1, 1, 1], { nodes: [{}] });
    const b = harness("/nodes/0/translation", "float3", [1, 1, 1], { nodes: [] });
    for (let i = 0; i < 3; i += 1) {
      a.tick();
      b.tick();
    }
    expect(a.counts()).toEqual({ out: 3, err: 0, writes: 3 });
    expect(b.counts()).toEqual({ out: 0, err: 3, writes: 0 });
  });
});

describe("pointer/set with a warm pointer-string memo: Object Model templates changed at run time", () => {
  const P = "/extensions/EXT_test/items/0/level";
  const rows = (type: "float" | "int", access: "rw" | "ro") => [{ template: "/extensions/EXT_test/items/{}/level", type, access, extension: "EXT_test" }];
  const doc = () => ({ extensions: { EXT_test: { items: [{ level: 1 }] } } });

  it("unregistering the template mid-run switches out -> err; registering it again switches back", () => {
    const registry = new ObjectModelRegistry(rows("float", "rw"));
    const h = harness(P, "float", [0.5], doc(), registry);
    h.tick(4);
    expect(h.counts()).toEqual({ out: 4, err: 0, writes: 4 });
    registry.unregister("EXT_test");
    h.tick(3);
    expect(h.counts()).toEqual({ out: 4, err: 3, writes: 4 });
    const undo = registry.register(rows("float", "rw"));
    h.tick(2);
    expect(h.counts()).toEqual({ out: 6, err: 3, writes: 6 });
    undo();
    h.tick(1);
    expect(h.counts()).toEqual({ out: 6, err: 4, writes: 6 });
  });

  it("a template registered only after the runtime has already failed the write becomes valid", () => {
    const registry = new ObjectModelRegistry();
    const h = harness(P, "float", [0.5], doc(), registry);
    h.tick(3);
    expect(h.counts()).toEqual({ out: 0, err: 3, writes: 0 });
    registry.register(rows("float", "rw"));
    h.tick(3);
    expect(h.counts()).toEqual({ out: 3, err: 3, writes: 3 });
  });

  it("a template re-registered read-only or with another type is honoured on the next write", () => {
    const registry = new ObjectModelRegistry(rows("float", "rw"));
    const h = harness(P, "float", [0.5], doc(), registry);
    h.tick(2);
    registry.unregister("EXT_test");
    registry.register(rows("float", "ro"));
    h.tick(2);
    expect(h.counts()).toEqual({ out: 2, err: 2, writes: 2 });
    registry.unregister("EXT_test");
    registry.register(rows("int", "rw"));
    h.tick(2);
    expect(h.counts()).toEqual({ out: 2, err: 4, writes: 2 });
  });
});

describe("pointer/set with a warm pointer-string memo: err and host notification are unchanged", () => {
  it("a templated index alternating between a valid and an invalid node takes out / err each time", () => {
    const h = harness("/nodes/[i]/translation", "float3", [1, 2, 3], { nodes: [{}, {}] });
    const expected = { out: 0, err: 0, writes: 0 };
    for (let round = 0; round < 4; round += 1) {
      for (const [i, ok] of [[0, true], [7, false], [1, true], [2, false], [-1, false]] as Array<[number, boolean]>) {
        h.runtime.variables[2] = { type: "int", data: [i] };
        h.tick();
        if (ok) {
          expected.out += 1;
          expected.writes += 1;
        } else {
          expected.err += 1;
        }
        expect(h.counts(), `round ${round} i=${i}`).toEqual(expected);
      }
    }
    expect(h.writes.map((w) => w.pointer).slice(0, 2)).toEqual(["/nodes/0/translation", "/nodes/1/translation"]);
  });

  it("read-only and type-mismatched targets take err on every activation and never write", () => {
    for (const [pointer, sig, value] of [
      ["/nodes/0/globalMatrix", "float4", [0, 0, 0, 1]],
      ["/nodes.length", "int", [3]],
      ["/nodes/0/translation", "float4", [0, 0, 0, 1]],
      ["/extensions/KHR_interactivity/activeCamera/position", "float3", [0, 0, 0]]
    ] as Array<[string, Sig, number[]]>) {
      const h = harness(pointer, sig, value, { nodes: [{}] });
      h.tick(4);
      expect(h.counts(), pointer).toEqual({ out: 0, err: 4, writes: 0 });
    }
  });

  it("writing the value that is already there still reaches the host every time (no write is dropped)", () => {
    const h = harness("/nodes/0/translation", "float3", [1, 2, 3], { nodes: [{ translation: [1, 2, 3] }] });
    h.tick(6);
    expect(h.counts()).toEqual({ out: 6, err: 0, writes: 6 });
    expect(h.writes.every((w) => w.pointer === "/nodes/0/translation" && JSON.stringify(w.value) === "[1,2,3]")).toBe(true);
  });
});

describe("pointer/set with a warm pointer-string memo still kills an in-flight pointer/interpolate", () => {
  // 0 event/onStart -> 1 pointer/interpolate (/nodes/0/translation -> [10,10,10] in 1 s, done -> 3)
  // 2 pointer/set /nodes/0/translation = [5,5,5]   (fired by hand)
  // 3 variable/set v0 = 1                           (the interpolation's done flow)
  const graph = {
    types: TYPES,
    variables: [{ type: T.int, value: [0] }],
    declarations: [{ op: "event/onStart" }, { op: "pointer/interpolate" }, { op: "pointer/set" }, { op: "variable/set" }],
    nodes: [
      { declaration: 0, flows: { out: { node: 1, socket: "in" } } },
      {
        declaration: 1,
        configuration: { pointer: { value: ["/nodes/0/translation"] }, type: { value: [T.float3] } },
        values: {
          value: { type: T.float3, value: [10, 10, 10] },
          duration: { type: T.float, value: [1] },
          p1: { type: T.float2, value: [0, 0] },
          p2: { type: T.float2, value: [1, 1] }
        },
        flows: { done: { node: 3, socket: "in" } }
      },
      { declaration: 2, configuration: { pointer: { value: ["/nodes/0/translation"] }, type: { value: [T.float3] } }, values: { value: { type: T.float3, value: [5, 5, 5] } } },
      { declaration: 3, configuration: { variables: { value: [0] } }, values: { "0": { type: T.int, value: [1] } } }
    ]
  } as unknown as Graph;

  it("on the first cycle and on every later one", () => {
    const writes: unknown[] = [];
    const runtime = createRuntime(graph, { nodes: [{ translation: [0, 0, 0] }] }, { onPointerSet: (_p, v) => void writes.push(v) });
    for (let cycle = 0; cycle < 3; cycle += 1) {
      executeFlow(runtime, 0);
      expect(runtime.scheduler.pointerInterpCount, `cycle ${cycle}`).toBe(1);
      advanceTime(runtime, 0.25);
      executeFlow(runtime, 2);
      expect(runtime.scheduler.pointerInterpCount, `cycle ${cycle}`).toBe(0);
      expect(runtime.gltf.nodes[0].translation).toEqual([5, 5, 5]);
      const before = writes.length;
      advanceTime(runtime, 2);
      expect(writes.length, "a killed interpolation writes nothing more").toBe(before);
      expect(runtime.gltf.nodes[0].translation).toEqual([5, 5, 5]);
      expect(runtime.variables[0].data[0], "its done flow never fires").toBe(0);
    }
  });

  it("an interpolation that is NOT overwritten still completes and fires done", () => {
    const runtime = createRuntime(graph, { nodes: [{ translation: [0, 0, 0] }] });
    executeFlow(runtime, 2);
    executeFlow(runtime, 2);
    executeFlow(runtime, 0);
    advanceTime(runtime, 0.5);
    advanceTime(runtime, 0.6);
    expect(runtime.gltf.nodes[0].translation).toEqual([10, 10, 10]);
    expect(runtime.variables[0].data[0]).toBe(1);
  });
});
