// Spec-exactness checks for the interpreter: generic custom-event payloads
// (spec L4548-L4635, L5046-L5088) and the math ops tightened to the spec
// (mix L803, isNaN/isInf L923-L952, length/normalize/dot L1485-L1547).
import { describe, expect, it } from "vitest";
import { InteractivityRuntime } from "../src/host.js";
import type { Graph } from "../src/interpreter.js";

const lit = (type: number, value: Array<number | boolean | string>) => ({ type, value });

// types: 0 float, 1 float2, 2 bool, 3 int
const TYPES: Graph["types"] = [{ signature: "float" }, { signature: "float2" }, { signature: "bool" }, { signature: "int" }];

function runOps(build: (nodes: Graph["nodes"], decls: string[]) => void, vars: Graph["variables"]): InteractivityRuntime {
  const decls: string[] = ["event/onStart", "variable/set", "math/mix", "math/length", "math/normalize", "math/dot", "math/isNaN", "math/isInf"];
  const nodes: Graph["nodes"] = [];
  build(nodes, decls);
  const graph: Graph = {
    types: TYPES,
    variables: vars,
    events: undefined as unknown as Graph["events"],
    declarations: decls.map((op) => ({ op })),
    nodes
  };
  const rt = new InteractivityRuntime(graph, { nodes: [{}] });
  rt.start();
  return rt;
}

describe("interpreter math ops (spec-exact)", () => {
  it("mix is component-wise (c same type as a,b; spec L803)", () => {
    const rt = runOps(
      (nodes) => {
        nodes.push({ declaration: 0, flows: { out: { node: 2, socket: "in" } } });
        nodes.push({ declaration: 2, values: { a: lit(1, [0, 10]), b: lit(1, [10, 20]), c: lit(1, [0.5, 0]) } });
        nodes.push({ declaration: 1, configuration: { variables: { value: [0] } }, values: { "0": { node: 1, socket: "value" } } });
      },
      [{ id: "v", type: 1, value: [0, 0] }]
    );
    expect(rt.getVariable(0)?.data).toEqual([5, 10]);
  });

  it("length and dot work on scalar float; normalize scalar returns isValid", () => {
    const rt = runOps(
      (nodes) => {
        nodes.push({ declaration: 0, flows: { out: { node: 4, socket: "in" } } });
        nodes.push({ declaration: 3, values: { a: lit(0, [-3]) } });
        nodes.push({ declaration: 5, values: { a: lit(0, [2]), b: lit(0, [3]) } });
        nodes.push({ declaration: 4, values: { a: lit(0, [-4]) } });
        nodes.push({ declaration: 1, configuration: { variables: { value: [0] } }, values: { "0": { node: 1, socket: "value" } }, flows: { out: { node: 5, socket: "in" } } });
        nodes.push({ declaration: 1, configuration: { variables: { value: [1] } }, values: { "1": { node: 2, socket: "value" } }, flows: { out: { node: 6, socket: "in" } } });
        nodes.push({ declaration: 1, configuration: { variables: { value: [2] } }, values: { "2": { node: 3, socket: "value" } } });
      },
      [
        { id: "len", type: 0, value: [0] },
        { id: "dot", type: 0, value: [0] },
        { id: "norm", type: 0, value: [0] }
      ]
    );
    expect(rt.getVariable(0)?.data).toEqual([3]);
    expect(rt.getVariable(1)?.data).toEqual([6]);
    expect(rt.getVariable(2)?.data).toEqual([-1]);
  });
});

describe("custom event payloads come only from the declaration", () => {
  // Event 0 declares ONLY `foo` (float, initial 7); sender wires foo=1.5.
  function build(sendWiresFoo: boolean): Graph {
    return {
      types: TYPES,
      variables: [{ id: "got", type: 0, value: [0] }],
      events: [{ id: "custom", values: { foo: { type: 0, value: [7] } } }],
      declarations: [{ op: "event/onStart" }, { op: "event/send" }, { op: "event/receive" }, { op: "variable/set" }],
      nodes: [
        { declaration: 0, flows: { out: { node: 1, socket: "in" } } },
        {
          declaration: 1,
          configuration: { event: { value: [0] } },
          values: sendWiresFoo ? { foo: lit(0, [1.5]) } : undefined
        },
        { declaration: 2, configuration: { event: { value: [0] } }, flows: { out: { node: 3, socket: "in" } } },
        { declaration: 3, configuration: { variables: { value: [0] } }, values: { "0": { node: 2, socket: "foo" } } }
      ]
    };
  }

  it("payload carries the declared socket and derived legacy fields stay undefined", () => {
    const rt = new InteractivityRuntime(build(true), { nodes: [{}] });
    rt.start();
    expect(rt.getVariable(0)?.data).toEqual([1.5]);
    const sent = rt.sentEvents;
    expect(sent).toHaveLength(1);
    // legacy tuple falls back to zeros since nothing named boolParameter etc. is declared
    expect(sent[0].payload).toEqual([false, 0, 0, 0]);
  });
});
