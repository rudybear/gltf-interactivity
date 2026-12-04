// Regression tests for six deviations found by the gltf-cts conformance
// suite (KHR_interactivity spec + ObjectModel.adoc): input flow socket names,
// unsupported operations, `*.length` of absent arrays, matrix-only nodes,
// escaped template parameter ids and simultaneous variable/set.
import { describe, expect, it } from "vitest";
import { InteractivityRuntime } from "../src/host.js";
import type { Graph } from "../src/interpreter.js";

// types: 0 bool, 1 int, 2 float3
const TYPES: Graph["types"] = [{ signature: "bool" }, { signature: "int" }, { signature: "float3" }];
const lit = (type: number, value: Array<number | boolean | string>) => ({ type, value });

function start(graph: Graph, gltf: unknown = { nodes: [{}] }) {
  const rt = new InteractivityRuntime(graph, gltf as never);
  rt.start();
  return rt;
}

describe("input flow sockets (spec l.5412-5415) and unsupported operations (l.339-346)", () => {
  function graph(socket: string): Graph {
    return {
      types: TYPES,
      variables: [{ id: "hit", type: 0, value: [false] }],
      declarations: [{ op: "event/onStart" }, { op: "variable/set" }],
      nodes: [
        { declaration: 0, flows: { out: { node: 1, socket } } },
        { declaration: 1, configuration: { variables: { value: [0] } }, values: { "0": lit(0, [true]) } }
      ]
    } as unknown as Graph;
  }
  it("a flow to the node's real input socket activates it", () => {
    expect(start(graph("in")).getVariable(0)?.data).toEqual([true]);
  });
  it("a flow to an input socket the node does not have does not activate it", () => {
    expect(start(graph("nope")).getVariable(0)?.data).toEqual([false]);
    expect(start(graph("out")).getVariable(0)?.data).toEqual([false]);
  });
  it("flow/waitAll accepts only reset and 0..inputFlows-1", () => {
    const g = (socket: string): Graph =>
      ({
        types: TYPES,
        variables: [{ id: "hit", type: 0, value: [false] }],
        declarations: [{ op: "event/onStart" }, { op: "flow/waitAll" }, { op: "variable/set" }],
        nodes: [
          { declaration: 0, flows: { out: { node: 1, socket } } },
          { declaration: 1, configuration: { inputFlows: { value: [1] } }, flows: { completed: { node: 2, socket: "in" } } },
          { declaration: 2, configuration: { variables: { value: [0] } }, values: { "0": lit(0, [true]) } }
        ]
      }) as unknown as Graph;
    expect(start(g("0")).getVariable(0)?.data).toEqual([true]);
    expect(start(g("1")).getVariable(0)?.data).toEqual([false]);
    expect(start(g("x")).getVariable(0)?.data).toEqual([false]);
  });
  it("an unsupported operation never activates its output flows", () => {
    const g = {
      types: TYPES,
      variables: [{ id: "hit", type: 0, value: [false] }],
      declarations: [{ op: "event/onStart" }, { op: "variable/set" }, { op: "EXT_vendor/unknownOp", extension: "EXT_vendor" }],
      nodes: [
        { declaration: 0, flows: { out: { node: 1, socket: "in" } } },
        { declaration: 2, flows: { out: { node: 2, socket: "in" } } },
        { declaration: 1, configuration: { variables: { value: [0] } }, values: { "0": lit(0, [true]) } }
      ]
    } as unknown as Graph;
    expect(start(g).getVariable(0)?.data).toEqual([false]);
  });
});

// onStart -> variable/set(0 <- pointer/get.value, 1 <- pointer/get.isValid)
function getGraph(pointer: string, typeIndex: number, extraValues: Record<string, unknown> = {}): Graph {
  return {
    types: TYPES,
    variables: [
      { id: "value", type: typeIndex, value: typeIndex === 2 ? [0, 0, 0] : [-1] },
      { id: "valid", type: 0, value: [false] }
    ],
    declarations: [{ op: "event/onStart" }, { op: "variable/set" }, { op: "pointer/get" }],
    nodes: [
      { declaration: 2, configuration: { pointer: { value: [pointer] }, type: { value: [typeIndex] } }, ...(Object.keys(extraValues).length ? { values: extraValues } : {}) },
      { declaration: 0, flows: { out: { node: 2, socket: "in" } } },
      {
        declaration: 1,
        configuration: { variables: { value: [0, 1] } },
        values: { "0": { node: 0, socket: "value" }, "1": { node: 0, socket: "isValid" } }
      }
    ]
  } as unknown as Graph;
}

describe("`*.length` of absent arrays (ObjectModel.adoc l.260)", () => {
  const gltf = { nodes: [{ children: [1] }, {}] };
  for (const pointer of ["/skins.length", "/animations.length", "/cameras.length", "/materials.length", "/meshes.length", "/scenes.length", "/nodes/1/children.length"]) {
    it(`${pointer} is valid and 0`, () => {
      const rt = start(getGraph(pointer, 1), gltf);
      expect(rt.getVariable(1)?.data).toEqual([true]);
      expect(rt.getVariable(0)?.data).toEqual([0]);
    });
  }
  it("a present array keeps its length; a missing parent element stays invalid", () => {
    expect(start(getGraph("/nodes.length", 1), gltf).getVariable(0)?.data).toEqual([2]);
    expect(start(getGraph("/nodes/0/children.length", 1), gltf).getVariable(0)?.data).toEqual([1]);
    expect(start(getGraph("/nodes/9/children.length", 1), gltf).getVariable(1)?.data).toEqual([false]);
  });
});

describe("nodes that only have a static matrix (ObjectModel.adoc l.198-205)", () => {
  // column-major: translation is the last column (12..14); scale 1, no rotation
  const matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 3, 4, 5, 1];
  it("translation reads the matrix's last column", () => {
    const rt = start(getGraph("/nodes/0/translation", 2), { nodes: [{ matrix }] });
    expect(rt.getVariable(1)?.data).toEqual([true]);
    expect(rt.getVariable(0)?.data).toEqual([3, 4, 5]);
  });
  it("rotation and scale are undefined for such a node", () => {
    expect(start(getGraph("/nodes/0/rotation", 2), { nodes: [{ matrix }] }).getVariable(1)?.data).toEqual([false]);
    expect(start(getGraph("/nodes/0/scale", 2), { nodes: [{ matrix }] }).getVariable(1)?.data).toEqual([false]);
  });
  it("a node without matrix keeps the TRS defaults", () => {
    expect(start(getGraph("/nodes/0/translation", 2), { nodes: [{}] }).getVariable(0)?.data).toEqual([0, 0, 0]);
  });
  function setGraph(pointer: string): Graph {
    return {
      types: TYPES,
      variables: [{ id: "err", type: 0, value: [false] }],
      declarations: [{ op: "event/onStart" }, { op: "pointer/set" }, { op: "variable/set" }],
      nodes: [
        { declaration: 0, flows: { out: { node: 1, socket: "in" } } },
        {
          declaration: 1,
          configuration: { pointer: { value: [pointer] }, type: { value: [2] } },
          values: { value: lit(2, [7, 8, 9]) },
          flows: { err: { node: 2, socket: "in" } }
        },
        { declaration: 2, configuration: { variables: { value: [0] } }, values: { "0": lit(0, [true]) } }
      ]
    } as unknown as Graph;
  }
  it("writing translation updates the matrix; writing rotation / scale errs", () => {
    const rt = start(setGraph("/nodes/0/translation"), { nodes: [{ matrix }] });
    expect(rt.getVariable(0)?.data).toEqual([false]);
    const read = start(getGraph("/nodes/0/translation", 2), { nodes: [{ matrix: [...matrix.slice(0, 12), 7, 8, 9, 1] }] });
    expect(read.getVariable(0)?.data).toEqual([7, 8, 9]);
    expect(start(setGraph("/nodes/0/rotation"), { nodes: [{ matrix }] }).getVariable(0)?.data).toEqual([true]);
    expect(start(setGraph("/nodes/0/scale"), { nodes: [{ matrix }] }).getVariable(0)?.data).toEqual([true]);
  });
});

describe("escaped template parameter ids (spec l.3893-4021)", () => {
  it("[my~1index] resolves the input socket my/index", () => {
    const rt = start(getGraph("/nodes/[my~1index]/translation", 2, { "my/index": lit(1, [1]) }), { nodes: [{}, { translation: [1, 2, 3] }] });
    expect(rt.getVariable(1)?.data).toEqual([true]);
    expect(rt.getVariable(0)?.data).toEqual([1, 2, 3]);
  });
  it("[a~0b] resolves the input socket a~b", () => {
    const rt = start(getGraph("/nodes/[a~0b]/translation", 2, { "a~b": lit(1, [1]) }), { nodes: [{}, { translation: [4, 5, 6] }] });
    expect(rt.getVariable(0)?.data).toEqual([4, 5, 6]);
  });
});

describe("variable/set with several variables (spec l.3754-3760)", () => {
  it("evaluates all inputs before assigning: a = b, b = a swaps", () => {
    const g = {
      types: TYPES,
      variables: [
        { id: "a", type: 1, value: [1] },
        { id: "b", type: 1, value: [2] }
      ],
      declarations: [{ op: "event/onStart" }, { op: "variable/set" }, { op: "variable/get" }],
      nodes: [
        { declaration: 2, configuration: { variable: { value: [0] } } },
        { declaration: 2, configuration: { variable: { value: [1] } } },
        { declaration: 0, flows: { out: { node: 3, socket: "in" } } },
        {
          declaration: 1,
          configuration: { variables: { value: [0, 1] } },
          values: { "0": { node: 1, socket: "value" }, "1": { node: 0, socket: "value" } }
        }
      ]
    } as unknown as Graph;
    const rt = start(g);
    expect(rt.getVariable(0)?.data).toEqual([2]);
    expect(rt.getVariable(1)?.data).toEqual([1]);
  });
});
