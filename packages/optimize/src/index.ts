// @gltfi/optimize: explicit, opt-in rewrites of a KHR_interactivity graph that
// keep its behaviour. Nothing in this repository calls it unless the user asks
// (`gltfi optimize`, or this library). See docs/design/graph-optimizer.md.
import { exportGraph, importGraph, type Diagnostic, type Graph } from "@gltfi/ir";
import { validateGraph, type VGraph } from "@gltfi/verify";
import { DEFAULT_MAX_SEQUENCE_OUTPUTS, mergeSequences } from "./merge-sequences.js";

export { DEFAULT_MAX_SEQUENCE_OUTPUTS } from "./merge-sequences.js";

/** Every pass, in the order they run. */
export const OPTIMIZER_PASSES = ["merge-sequences"] as const;
export type OptimizerPass = (typeof OPTIMIZER_PASSES)[number];

export type OptimizeOptions = {
  /** Which passes to run; default: all of {@link OPTIMIZER_PASSES}. */
  passes?: readonly OptimizerPass[];
  /**
   * merge-sequences never makes a `flow/sequence` with more outputs than this.
   * Implementations may reject graphs whose sequences exceed a limit of their
   * own (spec, "Static Limits"). Default {@link DEFAULT_MAX_SEQUENCE_OUTPUTS}.
   */
  maxSequenceOutputs?: number;
};

export type PassReport = { pass: OptimizerPass; nodesRemoved: number };

export type OptimizeResult = {
  /** The optimized graph, or the input object itself when `changed` is false. */
  graph: Graph;
  changed: boolean;
  /** Set when the graph was left alone because its behaviour could not be vouched for. */
  refused: boolean;
  passes: PassReport[];
  /** Index of each input node in `graph`; -1 for a removed node. */
  nodeMap: number[];
  /** Why the graph was refused (GO0xx, plus the diagnostics that caused it). */
  diagnostics: Diagnostic[];
};

/**
 * Runs the passes on `graph`. The input is never modified; everything a pass
 * does not touch (variables, events, types, declarations, extras) is carried
 * over as it is, in the same order. Deterministic, and idempotent for the same
 * options.
 */
export function optimizeGraph(graph: Graph, options: OptimizeOptions = {}): OptimizeResult {
  const names = options.passes ?? OPTIMIZER_PASSES;
  for (const name of names) {
    if (!OPTIMIZER_PASSES.includes(name)) {
      throw new Error(`unknown optimizer pass "${name}" (known: ${OPTIMIZER_PASSES.join(", ")})`);
    }
  }
  const maxOutputs = options.maxSequenceOutputs ?? DEFAULT_MAX_SEQUENCE_OUTPUTS;
  if (!Number.isInteger(maxOutputs) || maxOutputs < 2) {
    throw new Error(`maxSequenceOutputs must be an integer of at least 2, got ${maxOutputs}`);
  }

  const unchanged = (refused: boolean, diagnostics: Diagnostic[]): OptimizeResult => ({
    graph,
    changed: false,
    refused,
    passes: refused ? [] : OPTIMIZER_PASSES.filter((p) => names.includes(p)).map((pass) => ({ pass, nodesRemoved: 0 })),
    nodeMap: (graph.nodes ?? []).map((_, i) => i),
    diagnostics
  });
  const refuse = (code: string, message: string, causes: Diagnostic[]): OptimizeResult =>
    unchanged(true, [{ severity: "error", code, message }, ...causes]);

  // An invalid graph has no behaviour to preserve.
  const before = validateGraph(graph as unknown as VGraph);
  if (!before.ok) {
    return refuse("GO001", "graph not optimized: it is invalid", before.diagnostics.filter((d) => d.severity === "error"));
  }
  // The rest of the toolchain could not vouch for the result (the scripts are
  // the readable form of the graph, and the check below goes through the IR).
  const reference = reexport(graph);
  if (reference.diagnostics.length > 0) {
    return refuse("GO002", "graph not optimized: this toolchain can only approximate it", reference.diagnostics);
  }

  const merged = names.includes("merge-sequences") ? mergeSequences(graph, maxOutputs) : null;
  if (!merged) {
    return unchanged(false, []);
  }

  // Independent check of the result: the exporter flattens sequences, so the
  // original and the optimized graph must come out of import -> export as the
  // same text, with no new diagnostics.
  const after = validateGraph(merged.graph as unknown as VGraph);
  if (!after.ok) {
    return refuse("GO003", "graph not optimized: the optimizer produced an invalid graph (a bug, please report)", after.diagnostics.filter((d) => d.severity === "error"));
  }
  const result = reexport(merged.graph);
  if (result.diagnostics.length > 0 || result.text !== reference.text) {
    return refuse("GO003", "graph not optimized: the result does not mean the same as the input (a bug, please report)", result.diagnostics);
  }
  return {
    graph: merged.graph,
    changed: true,
    refused: false,
    passes: [{ pass: "merge-sequences", nodesRemoved: graph.nodes.length - merged.graph.nodes.length }],
    nodeMap: merged.nodeMap,
    diagnostics: []
  };
}

function reexport(graph: Graph): { text: string; diagnostics: Diagnostic[] } {
  const { module, diagnostics } = importGraph(graph);
  const problems = diagnostics.filter((d) => d.severity !== "info");
  if (problems.length > 0) {
    return { text: "", diagnostics: problems };
  }
  const exported = exportGraph(module);
  return { text: JSON.stringify(exported.graph), diagnostics: exported.diagnostics.filter((d) => d.severity === "error") };
}
