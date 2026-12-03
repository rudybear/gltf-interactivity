// validateGraph (kernel validateGraphObject) must reject graphs that use
// overloads / sockets the spec does not define (math ops: Specification.adoc
// L418, L803, L923-L952, L1652-L1684, L1884; event sockets: L4548-L4635,
// L5046-L5088) and accept the spec forms.
import { describe, expect, it } from "vitest";
import { validateGraph, type VGraph } from "../src/index.js";

const TYPES = ["float", "float2", "float3", "float4", "float2x2", "float3x3", "float4x4", "bool", "int"];
const ti = (s: string) => TYPES.indexOf(s);
const zeros = (n: number) => Array.from({ length: n }, () => 0);
const COUNT: Record<string, number> = { float: 1, float2: 2, float3: 3, float4: 4, float2x2: 4, float3x3: 9, float4x4: 16 };
const lit = (type: string) => ({ type: ti(type), value: type === "bool" ? [false] : type === "int" ? [0] : zeros(COUNT[type]) });

function opGraph(op: string, inputs: Record<string, string>, outputSocket?: string): VGraph {
  const values = Object.fromEntries(Object.entries(inputs).map(([k, t]) => [k, lit(t)]));
  const graph: VGraph = {
    types: TYPES.map((signature) => ({ signature })),
    declarations: [{ op }, { op: "debug/log" }],
    nodes: [{ declaration: 0, values }]
  };
  if (outputSocket) {
    graph.nodes.push({
      declaration: 1,
      configuration: { severity: { value: [0] }, message: { value: ["{x}"] } },
      values: { x: { node: 0, socket: outputSocket } }
    } as never);
  }
  return graph;
}

const errors = (g: VGraph) => validateGraph(g).diagnostics.filter((d) => d.severity === "error");

describe("validateGraph rejects removed overloads", () => {
  it.each([
    ["math/sin on float2x2", "math/sin", { a: "float2x2" }],
    ["math/sqrt on float4x4", "math/sqrt", { a: "float4x4" }],
    ["math/isNaN on float3", "math/isNaN", { a: "float3" }],
    ["math/isInf on float2", "math/isInf", { a: "float2" }],
    ["math/transform float3 x float4x4", "math/transform", { a: "float3", b: "float4x4" }],
    ["math/transform matrix-first", "math/transform", { a: "float3x3", b: "float3" }],
    ["math/slerp on float4", "math/slerp", { a: "float4", b: "float4", c: "float" }],
    ["math/mix with scalar c on a vector", "math/mix", { a: "float3", b: "float3", c: "float" }]
  ])("%s", (_name, op, inputs) => {
    expect(validateGraph(opGraph(op, inputs)).ok).toBe(false);
    expect(errors(opGraph(op, inputs)).length).toBeGreaterThan(0);
  });

  it("math/matDecompose has no isValid output socket", () => {
    const g = opGraph("math/matDecompose", { a: "float4x4" }, "isValid");
    g.nodes[1].values = { x: { node: 0, socket: "isValid" } } as never;
    const errs = errors(g);
    expect(errs.some((d) => d.code === "GV148" && d.message.includes("isValid"))).toBe(true);
  });
});

describe("validateGraph accepts the spec overloads", () => {
  it.each([
    ["math/sin float3", "math/sin", { a: "float3" }],
    ["math/sin float", "math/sin", { a: "float" }],
    ["math/length float", "math/length", { a: "float" }],
    ["math/isNaN float", "math/isNaN", { a: "float" }],
    ["math/transform float3 x float3x3", "math/transform", { a: "float3", b: "float3x3" }],
    ["math/transform float4 x float4x4", "math/transform", { a: "float4", b: "float4x4" }],
    ["math/slerp float3", "math/slerp", { a: "float3", b: "float3", c: "float" }],
    ["math/mix float3 x3", "math/mix", { a: "float3", b: "float3", c: "float3" }],
    ["math/matDecompose", "math/matDecompose", { a: "float4x4" }]
  ])("%s", (_name, op, inputs) => {
    expect(errors(opGraph(op, inputs))).toEqual([]);
  });

  it("math/matDecompose exposes translation/rotation/scale", () => {
    for (const socket of ["translation", "rotation", "scale"]) {
      const g = opGraph("math/matDecompose", { a: "float4x4" }, socket);
      expect(errors(g), socket).toEqual([]);
    }
  });
});

describe("event/receive and event/send sockets come from the event declaration", () => {
  function eventGraph(declared: Record<string, string>, read: string, sendValues: Record<string, string> = declared): VGraph {
    return {
      types: TYPES.map((signature) => ({ signature })),
      events: [{ id: "e", ...(Object.keys(declared).length > 0 ? { values: Object.fromEntries(Object.entries(declared).map(([k, t]) => [k, lit(t)])) } : {}) }],
      declarations: [{ op: "event/receive" }, { op: "debug/log" }, { op: "event/send" }, { op: "event/onStart" }],
      nodes: [
        { declaration: 0, configuration: { event: { value: [0] } } },
        { declaration: 1, configuration: { severity: { value: [0] }, message: { value: ["{x}"] } }, values: { x: { node: 0, socket: read } } },
        { declaration: 3 },
        {
          declaration: 2,
          configuration: { event: { value: [0] } },
          ...(Object.keys(sendValues).length > 0 ? { values: Object.fromEntries(Object.entries(sendValues).map(([k, t]) => [k, lit(t)])) } : {})
        }
      ]
    } as VGraph;
  }

  it("reading a declared value is accepted", () => {
    expect(errors(eventGraph({ intParameter: "int" }, "intParameter")).map((d) => d.code + d.message)).toEqual([]);
  });
  it("reading boolParameter when the event does not declare it is rejected", () => {
    const errs = errors(eventGraph({ intParameter: "int" }, "boolParameter"));
    expect(errs.some((d) => d.code === "GV148")).toBe(true);
  });
  it("reading the `event` output is accepted without any declared values", () => {
    expect(errors(eventGraph({}, "event")).map((d) => d.code + d.message)).toEqual([]);
  });
  it("event/send with an EXTRA (undeclared) value socket is accepted: spec L5680-L5700 step 9-10 (extra sockets must be valid but do not affect operation)", () => {
    expect(errors(eventGraph({ intParameter: "int" }, "intParameter", { intParameter: "int" }))).toEqual([]);
    const extra = validateGraph(eventGraph({ intParameter: "int" }, "intParameter", { boolParameter: "bool", intParameter: "int" }));
    expect(extra.ok).toBe(true);
    // ...but a MISSING declared socket is rejected (step 9).
    expect(errors(eventGraph({ intParameter: "int" }, "intParameter", { boolParameter: "bool" })).some((d) => d.code === "GV164")).toBe(true);
  });
});
