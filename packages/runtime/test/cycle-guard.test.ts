// The cycle guard of value evaluation (see docs/design/interpreter-cycle-guard.md)
// no longer builds a Set of "node:socket" strings per flow node. These tests pin
// what the Set-based guard did, on graphs the validator rejects (value links
// that point forward or at themselves) and that hosts can still run with
// `validate: false`: a pair requested while it is being computed reads as the
// float default (NaN); everything else is computed normally.
//
// Every expectation here was also checked against the Set-based interpreter
// (commit 8e57102) by running this file there.
import { describe, expect, it } from "vitest";
import { createRuntime, executeFlow, type Graph } from "../src/interpreter.js";

const FLOAT = 0;
const BOOL = 1;
const TYPES = [{ signature: "float" }, { signature: "bool" }];
const lit = (value: number) => ({ type: FLOAT, value: [value] });
const link = (node: number, socket = "value") => ({ node, socket });

// Value nodes first, then `event/onStart -> variable/set { v0 = <source> }`.
// Returns v0 after the flow ran.
function evaluate(valueNodes: Array<{ op: string; values?: Record<string, unknown> }>, source: { node: number; socket: string }, variableType = FLOAT) {
  const ops = [...new Set(valueNodes.map((n) => n.op)), "event/onStart", "variable/set"];
  const nodes: unknown[] = valueNodes.map((n) => ({ declaration: ops.indexOf(n.op), ...(n.values ? { values: n.values } : {}) }));
  const start = nodes.length;
  nodes.push({ declaration: ops.indexOf("event/onStart"), flows: { out: { node: start + 1, socket: "in" } } });
  nodes.push({ declaration: ops.indexOf("variable/set"), configuration: { variables: { value: [0] } }, values: { "0": source } });
  const graph = {
    types: TYPES,
    variables: [{ type: variableType, value: [variableType === BOOL ? false : 0] }],
    declarations: ops.map((op) => ({ op })),
    nodes
  } as unknown as Graph;
  const runtime = createRuntime(graph, {}, { validate: false });
  executeFlow(runtime, start);
  return runtime.variables[0].data[0];
}

describe("cycle guard: cycles read as the float default", () => {
  it("a node that reads its own output", () => {
    // isNaN(self): the inner read is cut off and yields NaN, so the node is true
    expect(evaluate([{ op: "math/isNaN", values: { a: link(0) } }], link(0), BOOL)).toBe(true);
    expect(evaluate([{ op: "math/add", values: { a: link(0), b: lit(2) } }], link(0))).toBeNaN();
  });

  it("two nodes that read each other", () => {
    // 0: neg(1)   1: isNaN(0)  -- read from 1: 1 -> 0 -> 1 (cut: NaN) => neg(NaN) = NaN => isNaN = true
    const nodes = [{ op: "math/neg", values: { a: link(1) } }, { op: "math/isNaN", values: { a: link(0) } }];
    expect(evaluate(nodes, link(1), BOOL)).toBe(true);
  });

  it("a cycle whose closing step goes to a LOWER index, two steps after a forward link", () => {
    // 0: neg(2)  1: neg(0)  2: neg(1)   read from 0: 0 -> 2 (forward) -> 1 (lower) -> 0 (lower, closes the cycle)
    const nodes = [{ op: "math/neg", values: { a: link(2) } }, { op: "math/neg", values: { a: link(0) } }, { op: "math/neg", values: { a: link(1) } }];
    expect(evaluate(nodes, link(0))).toBeNaN();
    // and the same shape entered from a node outside the cycle
    expect(evaluate([...nodes, { op: "math/isNaN", values: { a: link(0) } }], link(3), BOOL)).toBe(true);
  });

  it("the cycle is cut exactly when the pair comes round again, not one round later", () => {
    // 0: not(2)  1: isNaN(0)  2: not(1)   read from 0: 0 -> 2 (forward) -> 1 -> 0 (cut: NaN)
    // => 1 = isNaN(NaN) = true, 2 = not(true) = false, 0 = not(false) = true.
    // One more round before the cut would flip the result.
    const nodes = [{ op: "math/not", values: { a: link(2) } }, { op: "math/isNaN", values: { a: link(0) } }, { op: "math/not", values: { a: link(1) } }];
    expect(evaluate(nodes, link(0), BOOL)).toBe(true);
  });

  it("the same node through another socket name is a different pair", () => {
    // 0: isNaN(a = node 0, socket "other"): "other" is evaluated (its own read of "other" is cut => true),
    // so "value" is isNaN(true) = false. Treating the node as in progress would give true.
    expect(evaluate([{ op: "math/isNaN", values: { a: link(0, "other") } }], link(0), BOOL)).toBe(false);
  });

  it("the guard is per (node, socket): another socket of a node in progress is evaluated", () => {
    // 0: combine2(a = 1.0, b = 0.1): asking for socket "0" of node 1 while "1" is in progress is not a cycle
    // 1: extract2(a = 0)
    const nodes = [{ op: "math/combine2", values: { a: link(1, "0"), b: link(1, "1") } }, { op: "math/extract2", values: { a: link(0) } }];
    expect(evaluate(nodes, link(1, "0"))).toBeNaN();
    expect(evaluate(nodes, link(1, "1"))).toBeNaN();
  });
});

describe("cycle guard: what is NOT a cycle is computed", () => {
  it("a forward link", () => {
    expect(evaluate([{ op: "math/neg", values: { a: link(1) } }, { op: "math/E" }], link(0))).toBe(-Math.E);
  });

  it("one pair read by two inputs of the same node", () => {
    expect(evaluate([{ op: "math/E" }, { op: "math/add", values: { a: link(0), b: link(0) } }], link(1))).toBe(2 * Math.E);
  });

  it("a diamond over forward links (the pair is finished, not in progress, when it is read again)", () => {
    // 0: add(1, 2)   1: neg(2)   2: E
    const nodes = [{ op: "math/add", values: { a: link(1), b: link(2) } }, { op: "math/neg", values: { a: link(2) } }, { op: "math/E" }];
    expect(evaluate(nodes, link(0))).toBe(0);
  });

  it("a node inside a cut cycle is still evaluated on its own afterwards", () => {
    // 0: add(0 (self, cut), 1)   1: neg(2)  2: E      then 3: add(1, 2) reads 1 and 2 again
    const nodes = [
      { op: "math/isNaN", values: { a: link(0) } },
      { op: "math/neg", values: { a: link(2) } },
      { op: "math/E" },
      { op: "math/select", values: { condition: link(0), a: link(1), b: lit(7) } }
    ];
    expect(evaluate(nodes, link(3))).toBe(-Math.E);
  });

  it("a long backward chain (valid graph) and a long forward chain", () => {
    const depth = 200;
    const backward = [{ op: "math/E" }, ...Array.from({ length: depth }, (_, i) => ({ op: "math/neg", values: { a: link(i) } }))];
    expect(evaluate(backward, link(depth))).toBe(Math.E);
    const forward = [...Array.from({ length: depth }, (_, i) => ({ op: "math/neg", values: { a: link(i + 1) } })), { op: "math/E" }];
    expect(evaluate(forward, link(0))).toBe(Math.E);
  });
});

describe("cycle guard: nothing carries over between flow nodes, flows or runtimes", () => {
  // 0: neg(1) (forward)   1: add(lit 1, 2)   2: <broken or fine>
  // 3: onStart -> 4: variable/set v0 = node 0
  function chainGraph(): Graph {
    return {
      types: TYPES,
      variables: [{ type: FLOAT, value: [0] }],
      declarations: [{ op: "math/neg" }, { op: "math/add" }, { op: "event/onStart" }, { op: "variable/set" }],
      nodes: [
        { declaration: 0, values: { a: link(1) } },
        { declaration: 1, values: { a: lit(1), b: link(2) } },
        { declaration: 0, values: { a: lit(4) } },
        { declaration: 2, flows: { out: { node: 4, socket: "in" } } },
        { declaration: 3, configuration: { variables: { value: [0] } }, values: { "0": link(0) } }
      ]
    } as unknown as Graph;
  }

  it("an evaluation that throws half way leaves nothing behind", () => {
    const runtime = createRuntime(chainGraph(), {}, { validate: false });
    const values = runtime.graph.nodes[2].values as Record<string, unknown>;
    const good = values.a;
    values.a = 5; // not an object: reading it throws while nodes 0, 1 and 2 are in progress
    expect(() => executeFlow(runtime, 3)).toThrow(TypeError);
    values.a = good;
    executeFlow(runtime, 3);
    expect(runtime.variables[0].data[0]).toBe(-(1 + -4));
    // ... also when the next evaluation starts in the middle of the abandoned chain
    values.a = 5;
    expect(() => executeFlow(runtime, 3)).toThrow(TypeError);
    values.a = link(0); // now a real cycle 0 -> 1 -> 2 -> 0
    executeFlow(runtime, 3);
    expect(runtime.variables[0].data[0]).toBeNaN();
    values.a = good;
    executeFlow(runtime, 3);
    expect(runtime.variables[0].data[0]).toBe(3);
  });

  it("a flow node activated from inside another one starts clean, and the outer one continues correctly", () => {
    // 0: random   1: neg(2) (forward)   2: neg(0)
    // 3: onStart -> 4: flow/for 0..3 { endIndex = lit } --loopBody--> 5: variable/set v0 = node 1
    //                                    --completed--> 6: variable/set v1 = node 1
    const graph = {
      types: TYPES,
      variables: [{ type: FLOAT, value: [0] }, { type: FLOAT, value: [0] }],
      declarations: [{ op: "math/random" }, { op: "math/neg" }, { op: "event/onStart" }, { op: "flow/for" }, { op: "variable/set" }],
      nodes: [
        { declaration: 0 },
        { declaration: 1, values: { a: link(2) } },
        { declaration: 1, values: { a: link(0) } },
        { declaration: 2, flows: { out: { node: 4, socket: "in" } } },
        {
          declaration: 3,
          configuration: { initialIndex: { value: [0] } },
          values: { startIndex: { type: FLOAT, value: [0] }, endIndex: { type: FLOAT, value: [3] } },
          flows: { loopBody: { node: 5, socket: "in" }, completed: { node: 6, socket: "in" } }
        },
        { declaration: 4, configuration: { variables: { value: [0] } }, values: { "0": link(1) } },
        { declaration: 4, configuration: { variables: { value: [1] } }, values: { "1": link(1) } }
      ]
    } as unknown as Graph;
    const runtime = createRuntime(graph, {}, { validate: false });
    const seen: number[] = [];
    let state = 123456789;
    const draw = () => (state = (1664525 * state + 1013904223) >>> 0) / 0xffffffff;
    executeFlow(runtime, 3);
    seen.push(runtime.variables[0].data[0] as number, runtime.variables[1].data[0] as number);
    // 3 loop bodies + the completed flow: 4 draws; v0 holds the 3rd, v1 the 4th (neg(neg(x)) = x)
    draw();
    draw();
    expect(seen).toEqual([draw(), draw()]);
  });

  it("two runtimes interleaved through a host callback do not see each other's evaluations", () => {
    // same graph in both: 0: neg(1) (forward)  1: E   2: onStart -> 3: pointer/set translation = combine3(0, 0, 0)...
    const make = (onPointerSet: (pointer: string, value: unknown) => void) =>
      createRuntime(
        {
          types: [...TYPES, { signature: "float3" }],
          variables: [{ type: FLOAT, value: [0] }],
          declarations: [{ op: "math/neg" }, { op: "math/E" }, { op: "math/combine3" }, { op: "event/onStart" }, { op: "pointer/set" }, { op: "variable/set" }],
          nodes: [
            { declaration: 0, values: { a: link(1) } },
            { declaration: 1 },
            { declaration: 2, values: { a: link(0), b: link(1), c: link(0) } },
            { declaration: 3, flows: { out: { node: 4, socket: "in" } } },
            {
              declaration: 4,
              configuration: { pointer: { value: ["/nodes/0/translation"] }, type: { value: [2] } },
              values: { value: link(2) },
              flows: { out: { node: 5, socket: "in" } }
            },
            { declaration: 5, configuration: { variables: { value: [0] } }, values: { "0": link(0) } }
          ]
        } as unknown as Graph,
        { nodes: [{}] },
        { validate: false, onPointerSet }
      );
    const inner = make(() => undefined);
    const writes: unknown[] = [];
    const outer = make((_pointer, value) => {
      writes.push(value);
      executeFlow(inner, 3); // re-entrant: another runtime runs inside this one's flow node
    });
    executeFlow(outer, 3);
    expect(writes).toEqual([[-Math.E, Math.E, -Math.E]]);
    expect(inner.gltf.nodes[0].translation).toEqual([-Math.E, Math.E, -Math.E]);
    expect(inner.variables[0].data[0]).toBe(-Math.E);
    expect(outer.variables[0].data[0]).toBe(-Math.E);
  });
});
