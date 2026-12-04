// IR-level regressions for two spec deviations (gltf-cts): variable/set with
// several variables evaluates ALL inputs before assigning (spec l.3754-3760),
// and pointer template parameter ids are JSON-pointer escaped (`[my~1index]` is
// the input socket `my/index`).
import { describe, expect, it } from "vitest";
import { exportGraph } from "../src/export.js";
import { importGraph, type Graph } from "../src/index.js";
import { formatPointerTemplate, parsePointerTemplate, pointerTemplateParams } from "../src/pointer.js";
import type { IRStmt } from "../src/model.js";

function swapGraph(): Graph {
  return {
    types: [{ signature: "int" }],
    variables: [
      { id: "a", type: 0, value: [1] },
      { id: "b", type: 0, value: [2] }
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
}

function flatten(stmt: IRStmt): IRStmt[] {
  return stmt.k === "seq" ? stmt.stmts.flatMap(flatten) : [stmt];
}

describe("variable/set with several variables", () => {
  it("captures the later inputs in temporaries before the first assignment", () => {
    const { module, diagnostics } = importGraph(swapGraph());
    expect(diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    const stmts = flatten(module.handlers[0].body);
    const firstSet = stmts.findIndex((s) => s.k === "setVar");
    const lets = stmts.filter((s) => s.k === "let");
    expect(lets.length).toBe(1);
    expect(stmts.findIndex((s) => s.k === "let")).toBeLessThan(firstSet);
    const sets = stmts.filter((s): s is Extract<IRStmt, { k: "setVar" }> => s.k === "setVar");
    expect(sets.map((s) => s.expr.k)).toEqual(["varGet", "temp"]);
  });

  it("exports back to ONE multi-variable variable/set node", () => {
    const { module } = importGraph(swapGraph());
    const { graph, diagnostics } = exportGraph(module);
    expect(diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    const sets = graph.nodes.filter((n) => graph.declarations[n.declaration].op === "variable/set");
    expect(sets).toHaveLength(1);
    expect(sets[0].configuration?.variables?.value).toEqual([0, 1]);
    // both inputs read the variables, so a swap stays a swap
    expect(Object.keys(sets[0].values ?? {}).sort()).toEqual(["0", "1"]);
  });
});

describe("pointer template parameter ids are JSON-pointer escaped", () => {
  it("decodes ~1 / ~0 in parameter names and re-encodes them when formatting", () => {
    const template = parsePointerTemplate("/nodes/[my~1index]/children/[a~0b]");
    expect(pointerTemplateParams(template).map((p) => p.name)).toEqual(["my/index", "a~b"]);
    expect(formatPointerTemplate(template)).toBe("/nodes/[my~1index]/children/[a~0b]");
  });
});
