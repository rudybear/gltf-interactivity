// Event payload + event/onSelect decisions (spec L4504-L4635, L5046;
// KHR_node_selectability README L89-L112):
//  - event/send and event/receive value sockets come ONLY from the event
//    declaration; export elides filler for undeclared standard slots and
//    rejects non-default arguments for them (GI213 / GIC032).
//  - rt.onSelect's stopPropagation flag lowers to a leading
//    event/stopPropagation node; imported graphs yield the explicit stmt.
import { describe, expect, it } from "vitest";
import { validateGraphObject } from "@gltfi/kernel";
import { checkModule } from "../src/check.js";
import { exportGraph } from "../src/export.js";
import { importGraph, type Graph, type IRModule, type IRStmt } from "../src/index.js";

const NAMEMAPS = { variables: [], events: [], stateSlots: [], procs: [] };
const c = (type: "bool" | "int" | "float", v: boolean | number) => ({ k: "const" as const, type, data: [v] });

function module(events: IRModule["events"], body: IRStmt, kind: "onStart" | "onSelect" = "onStart", config?: Record<string, unknown>): IRModule {
  return {
    variables: [],
    events,
    stateSlots: [],
    procs: [],
    handlers: [{ kind, config, params: [{ name: "event", type: "ref" }], body }],
    meta: { nameMaps: NAMEMAPS, sourceNodeIds: {} }
  };
}

const send = (eventId: number, args: ReturnType<typeof c>[]): IRStmt => ({ k: "emitEvent", eventId, args });

describe("event payload sockets come from the declaration", () => {
  const evOnlyInt = [{ name: "e", values: [{ name: "intParameter", type: "int" as const, default: { type: "int" as const, data: [0] } }] }];

  it("elides filler for undeclared standard slots, wires declared ones", () => {
    const m = module(evOnlyInt, send(0, [c("bool", false), c("int", 5), c("float", 0), c("float", 0)]));
    const { graph, diagnostics } = exportGraph(m);
    expect(diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    const sendNode = graph.nodes.find((n) => graph.declarations[n.declaration].op === "event/send")!;
    expect(Object.keys(sendNode.values ?? {})).toEqual(["intParameter"]);
    expect(validateGraphObject(graph).diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  });

  it("a non-default argument for an undeclared slot is an export error and a check error", () => {
    const m = module(evOnlyInt, send(0, [c("bool", true), c("int", 5), c("float", 0), c("float", 0)]));
    const { diagnostics } = exportGraph(m);
    const err = diagnostics.find((d) => d.code === "GI213");
    expect(err?.message).toContain("event e does not declare payload value boolParameter");
    expect(err?.message).toContain("spec L5046");
    expect(checkModule(m).some((d) => d.code === "GIC032")).toBe(true);
  });

  it("import: receive params / reads are exactly the declared values", () => {
    const m = module(evOnlyInt, send(0, [c("bool", false), c("int", 5), c("float", 0), c("float", 0)]));
    m.handlers.push({ kind: "receive", eventRef: 0, params: [], body: { k: "seq", stmts: [] } });
    const { graph } = exportGraph(m);
    const { module: back } = importGraph(graph as unknown as Graph);
    const recv = back.handlers.find((h) => h.kind === "receive")!;
    expect(recv.params.map((p) => p.name)).toEqual(["intParameter", "event"]);
  });
});

describe("event/onSelect stopPropagation", () => {
  const body: IRStmt = { k: "log", template: "hit", args: [] };

  it("lowers config.stopPropagation to a leading event/stopPropagation node; no config property", () => {
    const m = module([], body, "onSelect", { nodeIndex: 3, stopPropagation: true });
    const { graph, diagnostics } = exportGraph(m);
    expect(diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    const idx = graph.nodes.findIndex((n) => graph.declarations[n.declaration].op === "event/onSelect");
    expect(graph.nodes[idx].configuration).toEqual({ nodeIndex: { value: [3] } });
    const stopIdx = graph.nodes[idx].flows!.out!.node;
    expect(graph.declarations[graph.nodes[stopIdx].declaration].op).toBe("event/stopPropagation");
    expect(graph.nodes[stopIdx].values!.event).toEqual({ node: idx, socket: "event" });
    expect(validateGraphObject(graph).diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  });

  it("graph -> IR -> graph is stable and import yields the explicit stopPropagation stmt", () => {
    const m = module([], body, "onSelect", { nodeIndex: 3, stopPropagation: true });
    const g1 = exportGraph(m).graph;
    const { module: back } = importGraph(g1 as unknown as Graph);
    expect(back.handlers[0].config).toEqual({ nodeIndex: 3 });
    expect(JSON.stringify(back.handlers[0].body)).toContain('"k":"stopPropagation"');
    const g2 = exportGraph(back).graph;
    expect(g2).toEqual(g1);
  });

  it("does not duplicate an already-explicit leading stopPropagation", () => {
    const stop: IRStmt = { k: "stopPropagation", stopImmediate: c("bool", false), config: {} };
    const m = module([], { k: "seq", stmts: [stop, body] }, "onSelect", { nodeIndex: 3, stopPropagation: true });
    const { graph } = exportGraph(m);
    expect(graph.nodes.filter((n) => graph.declarations[n.declaration].op === "event/stopPropagation")).toHaveLength(1);
  });
});
