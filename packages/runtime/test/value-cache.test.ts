// The per-flow-node value cache (RuntimeGraph.nodeOutputs) is emptied by
// replacing the Map, not by Map.prototype.clear() -- see
// docs/design/interpreter-value-cache-gc.md for why. These tests pin what
// must NOT change with that: a value is shared inside one flow node and never
// across two (spec value caching, observable through math/random), and the
// cache never holds anything but the current flow node's values.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRuntime, executeFlow, type Graph, type RuntimeGraph } from "../src/interpreter.js";

const T = { int: 0, float: 1, float3: 2 } as const;
const TYPES = [{ signature: "int" }, { signature: "float" }, { signature: "float3" }];

// 0 math/random, 1 math/E          (value nodes first: value edges point backward)
// 2 event/onStart -> 3 variable/set { v0 = random, v1 = random, v3 = E } -> 4 variable/set { v2 = random }
const twoSets = {
  types: TYPES,
  variables: [0, 1, 2, 3].map(() => ({ type: T.float, value: [0] })),
  declarations: [{ op: "math/random" }, { op: "math/E" }, { op: "event/onStart" }, { op: "variable/set" }],
  nodes: [
    { declaration: 0 },
    { declaration: 1 },
    { declaration: 2, flows: { out: { node: 3, socket: "in" } } },
    {
      declaration: 3,
      configuration: { variables: { value: [0, 1, 3] } },
      values: { "0": { node: 0, socket: "value" }, "1": { node: 0, socket: "value" }, "3": { node: 1, socket: "value" } },
      flows: { out: { node: 4, socket: "in" } }
    },
    { declaration: 3, configuration: { variables: { value: [2] } }, values: { "2": { node: 0, socket: "value" } } }
  ]
} as unknown as Graph;

// 0 math/random, 1 math/combine3(random, random, 0)
// 2 event/onStart -> 3 flow/for 0..3 --loopBody--> 4 pointer/set /nodes/0/translation = combine3
const loop = {
  types: TYPES,
  declarations: [{ op: "math/random" }, { op: "math/combine3" }, { op: "event/onStart" }, { op: "flow/for" }, { op: "pointer/set" }],
  nodes: [
    { declaration: 0 },
    { declaration: 1, values: { a: { node: 0, socket: "value" }, b: { node: 0, socket: "value" }, c: { type: T.float, value: [0] } } },
    { declaration: 2, flows: { out: { node: 3, socket: "in" } } },
    {
      declaration: 3,
      configuration: { initialIndex: { value: [0] } },
      values: { startIndex: { type: T.int, value: [0] }, endIndex: { type: T.int, value: [3] } },
      flows: { loopBody: { node: 4, socket: "in" } }
    },
    { declaration: 4, configuration: { pointer: { value: ["/nodes/0/translation"] }, type: { value: [T.float3] } }, values: { value: { node: 1, socket: "value" } } }
  ]
} as unknown as Graph;

const num = (runtime: RuntimeGraph, i: number) => runtime.variables[i].data[0] as number;

afterEach(() => vi.restoreAllMocks());

describe("value cache: shared inside one flow node, never across flow nodes", () => {
  it("two reads of math/random by one flow node see one draw; the next flow node sees a new one", () => {
    const runtime = createRuntime(twoSets, {});
    executeFlow(runtime, 2);
    expect(num(runtime, 0)).toBe(num(runtime, 1));
    expect(num(runtime, 2)).not.toBe(num(runtime, 0));
    expect(num(runtime, 3)).toBeCloseTo(Math.E, 12);
    // exactly two draws happened: reproduce the generator
    let state = 123456789;
    const draw = () => (state = (1664525 * state + 1013904223) >>> 0) / 0xffffffff;
    expect(num(runtime, 0)).toBe(draw());
    expect(num(runtime, 2)).toBe(draw());
  });

  it("every loop iteration evaluates afresh, and one iteration's two reads still agree", () => {
    const writes: number[][] = [];
    const runtime = createRuntime(loop, { nodes: [{}] }, { onPointerSet: (_p, v) => void writes.push([...(v as number[])]) });
    executeFlow(runtime, 2);
    expect(writes).toHaveLength(3);
    for (const w of writes) {
      expect(w[0]).toBe(w[1]);
    }
    expect(new Set(writes.map((w) => w[0])).size).toBe(3);
  });

  it("the cache holds only the values of the flow node that ran last", () => {
    const runtime = createRuntime(twoSets, {});
    executeFlow(runtime, 2);
    // node 4 (the last flow node) read only node 0; node 1 (math/E) was read by node 3.
    expect([...runtime.nodeOutputs.keys()]).toEqual([0]);
    expect(runtime.nodeOutputs.get(0)?.get("value")).toEqual({ type: "float", data: [num(runtime, 2)] });
    expect(runtime.nodeOutputs).toBeInstanceOf(Map);
  });
});

describe("value cache: emptied by replacement, never cleared in place", () => {
  it("Map.prototype.clear is never called on a cache Map, and a flow that evaluated values leaves a different Map", () => {
    const runtime = createRuntime(twoSets, {});
    const seen = new Set<unknown>([runtime.nodeOutputs]);
    let current = runtime.nodeOutputs;
    Object.defineProperty(runtime, "nodeOutputs", {
      configurable: true,
      get: () => current,
      set: (map) => {
        seen.add(map);
        current = map;
      }
    });
    const cleared: unknown[] = [];
    const original = Map.prototype.clear;
    vi.spyOn(Map.prototype, "clear").mockImplementation(function (this: Map<unknown, unknown>) {
      if (seen.has(this)) {
        cleared.push(this);
      }
      return original.call(this);
    });
    const first = runtime.nodeOutputs;
    for (let i = 0; i < 5; i += 1) {
      executeFlow(runtime, 2);
    }
    expect(cleared).toHaveLength(0);
    expect(runtime.nodeOutputs).not.toBe(first);
    // 5 runs x (node 3 leaves a non-empty cache that node 4 replaces; the next
    // run's first flow node replaces node 4's) => more than one Map was used.
    expect(seen.size).toBeGreaterThan(5);
  });

  it("an empty cache is left alone (no Map is allocated for flow nodes that read no values)", () => {
    const graph = {
      types: TYPES,
      declarations: [{ op: "event/onStart" }, { op: "flow/sequence" }],
      nodes: [{ declaration: 0, flows: { out: { node: 1, socket: "in" } } }, { declaration: 1 }]
    } as unknown as Graph;
    const runtime = createRuntime(graph, {});
    const before = runtime.nodeOutputs;
    executeFlow(runtime, 0);
    executeFlow(runtime, 0);
    expect(runtime.nodeOutputs).toBe(before);
    expect(before.size).toBe(0);
  });
});
