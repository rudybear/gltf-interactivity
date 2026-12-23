// event/onTick nodes are no longer found by scanning every node on every tick:
// the list is remembered and rebuilt when the graph changes
// (docs/design/interpreter-ontick-index.md). These tests pin what the scan did
// and which changes to a live graph are still followed.
import { describe, expect, it } from "vitest";
import { advanceTime, createRuntime, type Graph, type RuntimeGraph } from "../src/interpreter.js";

const DT = 1 / 60;
const TICK = 0;
const START = 1;
const SEQ = 2;

// declarations: 0 event/onTick, 1 event/onStart, 2 flow/sequence
function graphOf(declarationOfNode: number[]): Graph {
  return {
    declarations: [{ op: "event/onTick" }, { op: "event/onStart" }, { op: "flow/sequence" }],
    nodes: declarationOfNode.map((declaration) => ({ declaration }))
  } as unknown as Graph;
}

function make(declarationOfNode: number[]): RuntimeGraph {
  return createRuntime(graphOf(declarationOfNode), {}, { validate: false });
}

// the nodes activated by one tick, in order
function tick(runtime: RuntimeGraph, delta = DT): number[] {
  runtime.trace = [];
  advanceTime(runtime, delta);
  return runtime.trace;
}

describe("onTick phase: same activations as the per-tick scan", () => {
  it("activates every event/onTick node, in node order, on every tick", () => {
    const runtime = make([SEQ, TICK, START, TICK, SEQ, TICK]);
    expect(tick(runtime)).toEqual([1, 3, 5]);
    expect(tick(runtime)).toEqual([1, 3, 5]);
    expect(tick(runtime)).toEqual([1, 3, 5]);
  });

  it("activates nothing for a zero delta, and nothing in a graph without onTick nodes", () => {
    const runtime = make([TICK, TICK]);
    expect(tick(runtime, 0)).toEqual([]);
    expect(tick(runtime)).toEqual([0, 1]);
    expect(tick(make([START, SEQ]))).toEqual([]);
    expect(tick(make([]))).toEqual([]);
  });

  it("runs the handlers (not only the event nodes) and keeps runtimes apart", () => {
    const graph = graphOf([TICK, SEQ, TICK]);
    graph.nodes[0].flows = { out: { node: 1, socket: "in" } };
    const a = createRuntime(graph, {}, { validate: false });
    const b = make([SEQ, SEQ, SEQ, TICK]);
    expect(tick(a)).toEqual([0, 1, 2]);
    expect(tick(b)).toEqual([3]);
    expect(tick(a)).toEqual([0, 1, 2]);
    expect(tick(b)).toEqual([3]);
  });
});

describe("onTick phase: changes to a live graph that are followed on the next tick", () => {
  it("runtime.graph replaced", () => {
    const runtime = make([TICK, SEQ]);
    expect(tick(runtime)).toEqual([0]);
    runtime.graph = make([SEQ, TICK, TICK]).graph;
    expect(tick(runtime)).toEqual([1, 2]);
  });

  it("the nodes array replaced by one of the same length", () => {
    const runtime = make([TICK, SEQ]);
    expect(tick(runtime)).toEqual([0]);
    runtime.graph.nodes = [{ declaration: SEQ }, { declaration: TICK }];
    expect(tick(runtime)).toEqual([1]);
  });

  it("a node appended or removed", () => {
    const runtime = make([TICK, SEQ]);
    expect(tick(runtime)).toEqual([0]);
    runtime.graph.nodes.push({ declaration: TICK });
    expect(tick(runtime)).toEqual([0, 2]);
    runtime.graph.nodes.shift();
    expect(tick(runtime)).toEqual([1]);
  });

  it("a declaration's op edited in place, both ways", () => {
    const runtime = make([TICK, SEQ, TICK]);
    expect(tick(runtime)).toEqual([0, 2]);
    runtime.graph.declarations[TICK].op = "flow/sequence";
    expect(tick(runtime)).toEqual([]);
    runtime.graph.declarations[SEQ].op = "event/onTick";
    expect(tick(runtime)).toEqual([1]);
    runtime.graph.declarations[TICK].op = "event/onTick";
    expect(tick(runtime)).toEqual([0, 1, 2]);
  });

  it("the declarations array replaced or resized", () => {
    const runtime = make([TICK, SEQ]);
    expect(tick(runtime)).toEqual([0]);
    runtime.graph.declarations = [{ op: "flow/sequence" }, { op: "event/onStart" }, { op: "event/onTick" }];
    expect(tick(runtime)).toEqual([1]);
    runtime.graph.declarations.pop();
    expect(tick(runtime)).toEqual([]);
  });

  it("a malformed node throws on every tick until it is repaired", () => {
    const runtime = make([TICK, SEQ]);
    expect(tick(runtime)).toEqual([0]);
    const nodes = runtime.graph.nodes as unknown[];
    nodes.push(undefined);
    expect(() => advanceTime(runtime, DT)).toThrow(TypeError);
    expect(() => advanceTime(runtime, DT)).toThrow(TypeError);
    nodes[2] = { declaration: TICK };
    expect(tick(runtime)).toEqual([0, 2]);
  });
});

describe("onTick phase: the documented limit", () => {
  // The per-tick scan followed the two edits below immediately. The runtime never
  // did for event/receive nodes (indexed once in createRuntime), and nothing in
  // this repository edits a live graph this way. Pinned so the limit stays visible.
  it("a node's declaration index changed in place is not seen until the list is rebuilt", () => {
    const runtime = make([TICK, SEQ]);
    expect(tick(runtime)).toEqual([0]);
    runtime.graph.nodes[1].declaration = TICK;
    expect(tick(runtime)).toEqual([0]);
    runtime.graph.nodes = [...runtime.graph.nodes]; // any followed change rebuilds the list
    expect(tick(runtime)).toEqual([0, 1]);
  });

  it("a node object swapped inside the same array is not seen until the list is rebuilt", () => {
    const runtime = make([TICK, SEQ]);
    expect(tick(runtime)).toEqual([0]);
    runtime.graph.nodes[1] = { declaration: TICK };
    expect(tick(runtime)).toEqual([0]);
    runtime.graph.nodes.push({ declaration: SEQ });
    expect(tick(runtime)).toEqual([0, 1]);
  });
});
