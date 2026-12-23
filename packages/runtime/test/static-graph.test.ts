// The two graph modes of the interpreter (docs/design/static-graph-mode.md):
//  - default: the graph is live, an in-place edit is followed at once;
//  - `staticGraph: true`: the host promises to announce edits with
//    notifyGraphChanged, and the runtime works from what it derived once.
import { describe, expect, it } from "vitest";
import { advanceTime, createRuntime, executeFlow, notifyGraphChanged, type Graph, type GraphNode, type RuntimeGraph } from "../src/interpreter.js";
import { InteractivityRuntime } from "../src/host.js";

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

function make(declarationOfNode: number[], staticGraph?: boolean): RuntimeGraph {
  return createRuntime(graphOf(declarationOfNode), {}, { validate: false, staticGraph });
}

// the nodes activated by one tick, in order
function tick(runtime: RuntimeGraph, delta = DT): number[] {
  runtime.trace = [];
  advanceTime(runtime, delta);
  return runtime.trace;
}

describe.each([
  ["default mode", undefined],
  ["static graph mode", true]
])("%s: which nodes a tick activates", (_name, staticGraph) => {
  it("every event/onTick node, in node order, on every tick", () => {
    const runtime = make([SEQ, TICK, START, TICK, SEQ, TICK], staticGraph);
    for (let i = 0; i < 3; i += 1) {
      expect(tick(runtime)).toEqual([1, 3, 5]);
    }
  });

  it("nothing for a zero delta, nothing in a graph without onTick nodes", () => {
    const runtime = make([TICK, TICK], staticGraph);
    expect(tick(runtime, 0)).toEqual([]);
    expect(tick(runtime)).toEqual([0, 1]);
    expect(tick(make([START, SEQ], staticGraph))).toEqual([]);
    expect(tick(make([], staticGraph))).toEqual([]);
  });

  it("runs the handlers, not only the event nodes, and keeps runtimes apart", () => {
    const graph = graphOf([TICK, SEQ, TICK]);
    graph.nodes[0].flows = { out: { node: 1, socket: "in" } };
    const a = createRuntime(graph, {}, { validate: false, staticGraph });
    const b = make([SEQ, SEQ, SEQ, TICK], staticGraph);
    for (let i = 0; i < 2; i += 1) {
      expect(tick(a)).toEqual([0, 1, 2]);
      expect(tick(b)).toEqual([3]);
    }
  });
});

// Edits of a live runtime.graph and what the tick after each must activate.
const edits: Array<[string, number[], (runtime: RuntimeGraph) => void, number[]]> = [
  ["runtime.graph replaced", [TICK, SEQ], (r) => void (r.graph = make([SEQ, TICK, TICK]).graph), [1, 2]],
  ["the nodes array replaced", [TICK, SEQ], (r) => void (r.graph.nodes = [{ declaration: SEQ }, { declaration: TICK }]), [1]],
  ["a node appended", [TICK, SEQ], (r) => void r.graph.nodes.push({ declaration: TICK }), [0, 2]],
  ["a node removed", [TICK, SEQ, TICK], (r) => void r.graph.nodes.pop(), [0]],
  ["a node object swapped inside the array", [TICK, SEQ], (r) => void (r.graph.nodes[1] = { declaration: TICK }), [0, 1]],
  ["a node's declaration index changed in place", [TICK, SEQ], (r) => void (r.graph.nodes[1].declaration = TICK), [0, 1]],
  ["a declaration's op edited in place", [TICK, SEQ, TICK], (r) => void (r.graph.declarations[SEQ].op = "event/onTick"), [0, 1, 2]],
  ["the declarations array replaced", [TICK, SEQ], (r) => void (r.graph.declarations = [{ op: "flow/sequence" }, { op: "event/onStart" }, { op: "event/onTick" }]), [1]]
];

describe("default mode: every in-place edit is followed on the next tick, without a call", () => {
  it.each(edits)("%s", (_name, nodes, edit, expected) => {
    const runtime = make(nodes);
    tick(runtime);
    edit(runtime);
    expect(tick(runtime)).toEqual(expected);
  });

  it("an edit made by a handler during the tick phase is seen by the same phase", () => {
    // node 0 onTick -> variable-free sequence 1; the host callback edit is modelled by the trace array
    const runtime = make([TICK, SEQ, SEQ]);
    runtime.graph.nodes[0].flows = { out: { node: 1, socket: "in" } };
    const seen: number[] = [];
    runtime.trace = { push: (id: number) => (seen.push(id), id === 1 && (runtime.graph.nodes[2].declaration = TICK), seen.length) } as unknown as number[];
    advanceTime(runtime, DT);
    expect(seen).toEqual([0, 1, 2]);
  });

  it("a malformed node throws on every tick until it is repaired", () => {
    const runtime = make([TICK, SEQ]);
    const nodes = runtime.graph.nodes as unknown[];
    nodes.push(undefined);
    expect(() => advanceTime(runtime, DT)).toThrow(TypeError);
    expect(() => advanceTime(runtime, DT)).toThrow(TypeError);
    nodes[2] = { declaration: TICK };
    expect(tick(runtime)).toEqual([0, 2]);
  });
});

describe("static graph mode: an edit counts only once it is announced", () => {
  // Shrinking the node array is left out of the "stale" half: a stale index past
  // the end is an unkept promise with no useful behaviour to pin.
  it.each(edits.filter(([name]) => name !== "a node removed"))("%s: stale without the call, followed after it", (_name, nodes, edit, expected) => {
    const runtime = make(nodes, true);
    const before = tick(runtime);
    edit(runtime);
    const list = runtime.onTickNodes;
    expect(list).toEqual(before);
    expect(tick(runtime).filter((id) => before.includes(id))).toEqual(before);
    expect(runtime.onTickNodes).toBe(list);
    notifyGraphChanged(runtime);
    expect(tick(runtime)).toEqual(expected);
  });

  it("a node removed, announced", () => {
    const runtime = make([TICK, SEQ, TICK], true);
    expect(tick(runtime)).toEqual([0, 2]);
    runtime.graph.nodes.pop();
    notifyGraphChanged(runtime);
    expect(tick(runtime)).toEqual([0]);
  });

  it("the index exists from creation: an unannounced edit before the first tick is not followed either", () => {
    const runtime = make([TICK, SEQ], true);
    runtime.graph.nodes[1].declaration = TICK;
    expect(tick(runtime)).toEqual([0]);
  });

  it("a graph that cannot be indexed makes the call throw and leaves the runtime on its old index", () => {
    const runtime = make([TICK, SEQ], true);
    (runtime.graph.nodes as unknown[]).push(undefined);
    expect(() => notifyGraphChanged(runtime)).toThrow(TypeError);
    expect(tick(runtime)).toEqual([0]);
  });

  it("the call does not switch a default-mode runtime to static, nor back", () => {
    const live = make([TICK, SEQ]);
    notifyGraphChanged(live);
    expect(live.onTickNodes).toBeUndefined();
    live.graph.nodes[1].declaration = TICK;
    expect(tick(live)).toEqual([0, 1]);
    const fixed = make([TICK, SEQ], true);
    notifyGraphChanged(fixed);
    fixed.graph.nodes[1].declaration = TICK;
    expect(tick(fixed)).toEqual([0]);
  });
});

// event/onStart 0 -> event/send 1 (event 0); event/receive 2 -> variable/set v0 = 7
function messaging(): Graph {
  return {
    types: [{ signature: "int" }],
    variables: [{ id: "a", type: 0, value: [1] }],
    events: [{ id: "ping" }],
    declarations: [{ op: "event/onStart" }, { op: "event/send" }, { op: "event/receive" }, { op: "variable/set" }],
    nodes: [
      { declaration: 0, flows: { out: { node: 1, socket: "in" } } },
      { declaration: 1, configuration: { event: { value: [0] } } },
      { declaration: 2, configuration: { event: { value: [0] } }, flows: { out: { node: 3, socket: "in" } } },
      { declaration: 3, configuration: { variables: { value: [0] } }, values: { "0": { type: 0, value: [7] } } }
    ]
  } as unknown as Graph;
}
const setVar = (index: number, value: number): GraphNode =>
  ({ declaration: 3, configuration: { variables: { value: [index] } }, values: { [index]: { type: 0, value: [value] } } }) as GraphNode;

describe.each([
  ["default mode", false],
  ["static graph mode", true]
])("%s: notifyGraphChanged rebuilds what is derived once in both modes and keeps state", (_name, staticGraph) => {
  it("an added event/receive node and an added variable; current values survive", () => {
    const runtime = createRuntime(messaging(), {}, { staticGraph });
    executeFlow(runtime, 0);
    expect(runtime.variables[0].data).toEqual([7]);
    runtime.graph.variables.push({ id: "b", type: 0, value: [5] });
    runtime.graph.nodes.push({ declaration: 2, configuration: { event: { value: [0] } }, flows: { out: { node: 5, socket: "in" } } }, setVar(1, 9));
    notifyGraphChanged(runtime);
    expect(runtime.variables.map((v) => v.data[0])).toEqual([7, 5]);
    executeFlow(runtime, 0);
    expect(runtime.variables.map((v) => v.data[0])).toEqual([7, 9]);
  });

  it("InteractivityRuntime: an edit of the graph object it was given is read again", () => {
    const graph = messaging();
    const runtime = new InteractivityRuntime(graph, {}, null, { staticGraph });
    runtime.start();
    expect(runtime.getVariable(0).data).toEqual([7]);
    // a second onStart handler (host-side event index) and an onTick handler
    graph.declarations.push({ op: "event/onTick" });
    graph.variables.push({ id: "b", type: 0, value: [5] }, { id: "c", type: 0, value: [6] });
    graph.nodes.push(
      { declaration: 0, flows: { out: { node: 6, socket: "in" } } },
      { declaration: 4, flows: { out: { node: 7, socket: "in" } } },
      setVar(1, 11),
      setVar(2, 12)
    );
    runtime.start();
    runtime.tick(DT);
    expect(runtime.variableCount).toBe(1); // the runtime holds its own node list in both modes
    runtime.notifyGraphChanged();
    expect([1, 2].map((i) => runtime.getVariable(i).data[0])).toEqual([5, 6]);
    runtime.start();
    expect([1, 2].map((i) => runtime.getVariable(i).data[0])).toEqual([11, 6]);
    runtime.tick(DT);
    expect([1, 2].map((i) => runtime.getVariable(i).data[0])).toEqual([11, 12]);
    expect(runtime.getDiagnostics().nodes).toBe(8);
  });

  it("InteractivityRuntime: an edit that makes the graph invalid is refused and the runtime keeps running", () => {
    const graph = messaging();
    const runtime = new InteractivityRuntime(graph, {}, null, { staticGraph });
    graph.nodes.push({ declaration: 99 });
    expect(() => runtime.notifyGraphChanged()).toThrow(/KHR_interactivity|graph|declaration/i);
    runtime.start();
    expect(runtime.getVariable(0).data).toEqual([7]);
    expect(runtime.getDiagnostics().nodes).toBe(4);
  });
});
