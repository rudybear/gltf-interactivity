// @gltfi/optimize, pass merge-sequences (docs/design/graph-optimizer.md): what
// is merged, what must not be, and that the behaviour is the same.
import { describe, expect, it } from "vitest";
import type { Graph } from "@gltfi/ir";
import { equivalentGraphs, validateGraph, type VGraph } from "@gltfi/verify";
import { createRuntime, executeFlow, advanceTime, type Graph as RuntimeGraphJson } from "@gltfi/runtime";
import { DEFAULT_MAX_SEQUENCE_OUTPUTS, optimizeGraph } from "../src/index.js";
import { mergeSequences } from "../src/merge-sequences.js";

const DECLS = ["event/onStart", "flow/sequence", "variable/set", "flow/branch", "pointer/set", "math/random", "flow/setDelay", "variable/get", "math/add"];
const d = (op: string) => DECLS.indexOf(op);
type AnyNode = Graph["nodes"][number] & Record<string, unknown>;

function graphOf(nodes: AnyNode[], variables = 1): Graph {
  return {
    types: [{ signature: "float" }, { signature: "bool" }, { signature: "float3" }],
    variables: Array.from({ length: variables }, (_, i) => ({ name: `v${i}`, type: 0, value: [0] })),
    declarations: DECLS.map((op) => ({ op })),
    nodes
  } as Graph;
}
const to = (node: number, socket = "in") => ({ node, socket });
const start = (target: number): AnyNode => ({ declaration: d("event/onStart"), flows: { out: to(target) } });
const seq = (flows: Record<string, { node: number; socket: string }>): AnyNode => ({ declaration: d("flow/sequence"), flows });
const set = (v: number, variable = 0): AnyNode => ({
  declaration: d("variable/set"),
  configuration: { variables: { value: [variable] } },
  values: { [variable]: { type: 0, value: [v] } }
});
const opOf = (graph: Graph, i: number) => graph.declarations[graph.nodes[i].declaration].op;

// A trace entry is a node index or, for an event of a node (interpreter.ts),
// -1000 * kind - index.
const mapEntry = (entry: number, map: (i: number) => number) => (entry >= 0 ? map(entry) : -1000 * Math.floor(-entry / 1000) - map(-entry % 1000));

// Everything observable: executed nodes other than sequences (as indices of the
// graph the map leads to), pointer writes, variables.
function observe(graph: Graph, staticGraph: boolean, map: (i: number) => number = (i) => i) {
  const writes: string[] = [];
  const runtime = createRuntime(graph as unknown as RuntimeGraphJson, { nodes: [{}, {}] }, { staticGraph, onPointerSet: (p, v) => void writes.push(`${p}=${JSON.stringify(v)}`) });
  runtime.trace = [];
  graph.nodes.forEach((_, i) => opOf(graph, i) === "event/onStart" && executeFlow(runtime, i));
  for (let t = 0; t < 30; t += 1) advanceTime(runtime, 1 / 60);
  return { trace: runtime.trace.filter((i) => i < 0 || opOf(graph, i) !== "flow/sequence").map((i) => mapEntry(i, map)), writes, variables: runtime.variables };
}

function expectMerged(graph: Graph, removed: number, options = {}) {
  const text = JSON.stringify(graph);
  const result = optimizeGraph(graph, options);
  expect(result.diagnostics).toEqual([]);
  expect(JSON.stringify(graph)).toBe(text); // the input is left alone
  expect(graph.nodes.length - result.graph.nodes.length).toBe(removed);
  expect(result.changed).toBe(removed > 0);
  expect(validateGraph(result.graph as unknown as VGraph)).toEqual({ ok: true, diagnostics: [] });
  expect(equivalentGraphs(graph as unknown as VGraph, result.graph as unknown as VGraph)).toEqual({ equivalent: true });
  for (const staticGraph of [false, true]) {
    expect(observe(result.graph, staticGraph)).toEqual(observe(graph, staticGraph, (i) => result.nodeMap[i]));
  }
  const again = optimizeGraph(result.graph, options);
  expect(again.changed).toBe(false);
  expect(again.graph).toBe(result.graph);
  expect(JSON.stringify(optimizeGraph(JSON.parse(text), options).graph)).toBe(JSON.stringify(result.graph));
  return result;
}

describe("merge-sequences: merged", () => {
  it("an inner sequence is replaced in place by its outputs", () => {
    // 1: [3, 2, 6]   2: [4, 5]
    const r = expectMerged(graphOf([start(1), seq({ "0": to(3), "1": to(2), "2": to(6) }), seq({ "0": to(4), "1": to(5) }), set(1), set(2), set(3), set(4)]), 1);
    expect(r.graph.nodes[1].flows).toEqual({ "0": to(2), "1": to(3), "2": to(4), "3": to(5) });
    expect(r.nodeMap).toEqual([0, 1, -1, 2, 3, 4, 5]);
    expect(r.passes).toEqual([{ pass: "merge-sequences", nodesRemoved: 1 }]);
  });

  it("the chain the exporter writes for a list of statements, past ten outputs, gets padded ids", () => {
    // 12 statements: 11 two-output sequences, each [statement, rest]
    const nodes: AnyNode[] = [start(1)];
    for (let i = 0; i < 11; i += 1) nodes.push(seq({ "0": to(12 + i), "1": to(i < 10 ? 2 + i : 23) }));
    for (let i = 0; i < 12; i += 1) nodes.push(set(i + 1));
    const r = expectMerged(graphOf(nodes), 10);
    expect(Object.keys(r.graph.nodes[1].flows ?? {}).sort()).toEqual(["00", "01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11"]);
    expect(Object.keys(r.graph.nodes[1].flows ?? {}).sort().map((k) => r.graph.nodes[1].flows?.[k].node)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
  });

  it("the authored order is the UTF-16 order of the ids, not their numeric or JSON order", () => {
    const r = expectMerged(graphOf([start(1), seq({ "9": to(3), "10": to(2) }), seq({ b: to(4), B: to(5) }), set(1), set(2), set(3)]), 1);
    // "10" (inner: "B" then "b") runs before "9"
    expect(r.graph.nodes[1].flows).toEqual({ "0": to(4), "1": to(3), "2": to(2) });
  });

  it("everything else stays as it is: variables, types, declarations, extras, untouched sequences and their ids", () => {
    const g = graphOf([
      { ...start(1), extras: { note: "root" } },
      { ...seq({ a: to(2), b: to(3) }), extras: { note: "outer" } },
      seq({ x: to(5), y: to(6) }),
      { declaration: d("flow/branch"), values: { condition: { type: 1, value: [true] } }, flows: { true: to(4) } },
      seq({ s000: to(7), s001: to(8) }),
      set(1),
      set(2),
      set(3),
      set(4)
    ]);
    const r = expectMerged(g, 1);
    for (const key of ["types", "variables", "declarations"] as const) expect(r.graph[key]).toBe(g[key]);
    expect((r.graph.nodes[0] as AnyNode).extras).toEqual({ note: "root" });
    expect((r.graph.nodes[1] as AnyNode).extras).toEqual({ note: "outer" });
    expect(r.graph.nodes[3].flows).toEqual({ s000: to(6), s001: to(7) }); // under a branch: not merged, not renamed
  });
});

describe("merge-sequences: not merged", () => {
  const untouched: Array<[string, AnyNode[]]> = [
    ["an inner sequence entered from two outputs", [start(1), seq({ "0": to(2), "1": to(2) }), seq({ "0": to(3), "1": to(4) }), set(1), set(2)]],
    [
      "an inner sequence that something else also enters",
      [start(1), seq({ "0": to(2), "1": to(3) }), { declaration: d("flow/branch"), values: { condition: { type: 1, value: [true] } }, flows: { true: to(3) } }, seq({ "0": to(4), "1": to(5) }), set(1), set(2)]
    ],
    ["a sequence reached through another node", [start(1), seq({ "0": to(2), "1": to(4) }), { ...set(1), flows: { out: to(3) } }, seq({ "0": to(5), "1": to(6) }), set(2), set(3), set(4)]],
    ["an inner sequence with extras", [start(1), seq({ "0": to(2), "1": to(3) }), { ...seq({ "0": to(4), "1": to(5) }), extras: { note: "intro" } }, set(1), set(2), set(3)]],
    ["an inner sequence behind a link with extras", [start(1), seq({ "0": { ...to(2), extras: {} } as never, "1": to(3) }), seq({ "0": to(4), "1": to(5) }), set(1), set(2), set(3)]],
    ["an inner sequence without outputs", [start(1), seq({ "0": to(2), "1": to(3) }), { declaration: d("flow/sequence") }, set(1)]]
  ];
  it.each(untouched)("%s", (_name, nodes) => {
    const g = graphOf(nodes);
    expect(expectMerged(g, 0).graph).toBe(g);
  });

  it("a flow into a socket the inner sequence does not have: it does nothing and must keep doing nothing", () => {
    const g = graphOf([start(1), seq({ "0": to(2, "reset"), "1": to(3) }), seq({ "0": to(4), "1": to(5) }), set(1), set(2), set(3)]);
    expect(mergeSequences(g, 17)).toBeNull();
    expect(optimizeGraph(g)).toMatchObject({ refused: true, changed: false }); // the importer cannot express it either
  });

  it("the same op name under an extension is another operation", () => {
    const g = graphOf([start(1), seq({ "0": to(2), "1": to(3) }), { declaration: DECLS.length, flows: { "0": to(4) } }, set(1), set(2)]);
    g.declarations.push({ op: "flow/sequence", extension: "EXT_other" });
    expect(mergeSequences(g, 17)).toBeNull();
  });

  it("never more outputs than the limit", () => {
    const chain = (count: number) => {
      const nodes: AnyNode[] = [start(1)];
      for (let i = 0; i < count - 1; i += 1) nodes.push(seq({ "0": to(count + i), "1": to(i < count - 2 ? 2 + i : 2 * count - 1) }));
      for (let i = 0; i < count; i += 1) nodes.push(set(i + 1));
      return graphOf(nodes);
    };
    const widest = (g: Graph) => Math.max(...g.nodes.map((n, i) => (opOf(g, i) === "flow/sequence" ? Object.keys(n.flows ?? {}).length : 0)));
    expect(DEFAULT_MAX_SEQUENCE_OUTPUTS).toBe(17);
    expect(widest(expectMerged(chain(17), 15).graph)).toBe(17);
    expect(widest(expectMerged(chain(40), 36).graph)).toBe(17);
    expect(widest(expectMerged(chain(40), 38, { maxSequenceOutputs: 64 }).graph)).toBe(40);
    expect(widest(expectMerged(chain(9), 4, { maxSequenceOutputs: 3 }).graph)).toBe(3);
    // a sequence that is wider already is left alone, not split
    const wide = graphOf([start(1), seq({ a: to(2), b: to(3), c: to(4) }), set(1), set(2), set(3)]);
    expectMerged(wide, 0, { maxSequenceOutputs: 2 });
  });
});

describe("merge-sequences: order and value caching around the merged node", () => {
  it("err and out branches, a delay, a variable written by the output before, math/random", () => {
    const ptr = (pointer: string, value: AnyNode["values"], flows: AnyNode["flows"]): AnyNode => ({
      declaration: d("pointer/set"),
      configuration: { pointer: { value: [pointer] }, type: { value: [2] } },
      values: value,
      flows
    });
    const vec = { value: { type: 2, value: [1, 2, 3] } };
    const g = graphOf(
      [
        { declaration: d("math/random") },
        start(2),
        seq({ "0": to(5), "1": to(3), "2": to(12) }),
        seq({ "0": to(6), "1": to(4) }),
        seq({ "0": to(9), "1": to(10) }),
        ptr("/nodes/0/translation", vec, { out: to(7), err: to(8) }),
        ptr("/nodes/9/translation", vec, { out: to(7), err: to(8) }), // no such node: err
        set(1, 0),
        set(2, 0),
        { declaration: d("flow/setDelay"), values: { duration: { type: 0, value: [0.1] } }, flows: { out: to(13), done: to(14) } },
        { ...set(0, 1), values: { "1": { node: 0, socket: "value" } } }, // random -> v1
        { declaration: d("variable/get"), configuration: { variable: { value: [0] } } },
        { ...set(0, 2), values: { "2": { node: 11, socket: "value" } } }, // v0 -> v2
        { ...set(0, 3), values: { "3": { node: 0, socket: "value" } } }, // random -> v3
        set(7, 0)
      ],
      4
    );
    const r = expectMerged(g, 2);
    const { variables, writes } = observe(r.graph, false);
    expect(writes).toEqual(["/nodes/0/translation=[1,2,3]"]);
    expect(variables[2].data).toEqual([2]); // the err branch of the second write ran before
    expect(variables[1].data).not.toEqual(variables[3].data); // two flow nodes, two draws
    expect(variables[0].data).toEqual([7]);
  });
});

describe("optimizeGraph: refusals and options", () => {
  it("an invalid graph is refused and returned as it is", () => {
    const g = graphOf([start(1), seq({ "0": to(99) })]);
    const r = optimizeGraph(g);
    expect(r).toMatchObject({ changed: false, refused: true, passes: [] });
    expect(r.graph).toBe(g);
    expect(r.diagnostics[0].code).toBe("GO001");
    expect(r.diagnostics.length).toBeGreaterThan(1);
  });

  it("no passes: nothing changes; unknown pass or limit: throws", () => {
    const g = graphOf([start(1), seq({ "0": to(2), "1": to(3) }), seq({ "0": to(4), "1": to(5) }), set(1), set(2), set(3)]);
    expect(optimizeGraph(g, { passes: [] })).toMatchObject({ changed: false, refused: false, passes: [] });
    expect(() => optimizeGraph(g, { passes: ["inline" as never] })).toThrow(/unknown optimizer pass/);
    for (const maxSequenceOutputs of [1, 2.5, NaN]) expect(() => optimizeGraph(g, { maxSequenceOutputs })).toThrow(/maxSequenceOutputs/);
  });
});
