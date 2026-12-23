// Pass "merge-sequences": a `flow/sequence` that is an output of another
// `flow/sequence` is replaced, in place, by its own outputs.
//
//   A(0: x, 1: B, 2: y)  B(0: p, 1: q)   =>   A(0: x, 1: p, 2: q, 3: y)
//
// Why that is the same behaviour (KHR_interactivity, "Sequence" and "Socket
// Order"): a sequence has no state, no values and no other effect than
// activating its outputs one after the other, each after the previous one
// completed, ordered by socket id (UTF-16 code units). Activating B therefore
// IS activating p, then q, between x and y. Cached output values are dropped
// whenever a flow node runs, and what runs next is a flow node either way.
import type { Graph } from "@gltfi/ir";

type Node = Graph["nodes"][number];
type Flow = NonNullable<Node["flows"]>[string];

// The widest flow/sequence in the Khronos conformance corpus (f99d9b6): an
// implementation that runs those assets accepts it.
export const DEFAULT_MAX_SEQUENCE_OUTPUTS = 17;

// (a property set to undefined does not exist in JSON)
const onlyKeys = (value: object, allowed: readonly string[]): boolean =>
  Object.entries(value).every(([key, v]) => v === undefined || allowed.includes(key));

/** Returns null when there is nothing to merge. `graph` must be valid; it is not modified. */
export function mergeSequences(graph: Graph, maxOutputs: number): { graph: Graph; nodeMap: number[] } | null {
  const isSequence = (node: Node): boolean => {
    const declaration = graph.declarations[node.declaration];
    // under an extension the same op name is another (unsupported) operation
    return declaration.op === "flow/sequence" && declaration.extension === undefined;
  };
  const incoming = graph.nodes.map(() => 0);
  for (const node of graph.nodes) {
    for (const flow of Object.values(node.flows ?? {})) {
      incoming[flow.node] += 1;
    }
  }

  // The outputs of every sequence so far, in activation order.
  const outputs = new Map<number, Flow[]>();
  const removed = new Set<number>();
  const changed = new Set<number>();
  // Flows point forward in a valid graph, so going backward an inner sequence is
  // finished before the one that contains it.
  for (let index = graph.nodes.length - 1; index >= 0; index -= 1) {
    const node = graph.nodes[index];
    if (!isSequence(node)) {
      continue;
    }
    const flows = node.flows ?? {};
    const own = Object.keys(flows).sort().map((key) => flows[key]); // UTF-16 order, per spec
    let count = own.length;
    const merged: Flow[] = [];
    for (const flow of own) {
      const inner = absorbable(flow) ? outputs.get(flow.node) : undefined;
      if (!inner || count - 1 + inner.length > maxOutputs) {
        merged.push(flow);
        continue;
      }
      count += inner.length - 1;
      merged.push(...inner);
      removed.add(flow.node);
      changed.add(index);
    }
    outputs.set(index, merged);
  }
  if (removed.size === 0) {
    return null;
  }

  function absorbable(flow: Flow): boolean {
    const target = graph.nodes[flow.node];
    return (
      isSequence(target) &&
      // any other socket does not exist on a sequence: the flow does nothing
      (flow.socket ?? "in") === "in" &&
      // also entered from somewhere else: it has to stay
      incoming[flow.node] === 1 &&
      // no outputs: an authored placeholder, left alone
      (outputs.get(flow.node)?.length ?? 0) > 0 &&
      // extras, names or anything unknown would be lost with the node or the link
      onlyKeys(target, ["declaration", "flows"]) &&
      onlyKeys(flow, ["node", "socket"])
    );
  }

  // Drop the merged nodes, keep the order of the others, renumber the links.
  let next = 0;
  const nodeMap = graph.nodes.map((_, index) => (removed.has(index) ? -1 : next++));
  const relink = <T extends object>(link: T): T => ("node" in link ? { ...link, node: nodeMap[link.node as number] } : link);
  const relinkAll = <T extends object>(links: Record<string, T>): Record<string, T> =>
    Object.fromEntries(Object.entries(links).map(([key, link]) => [key, relink(link)]));
  const nodes: Node[] = [];
  graph.nodes.forEach((node, index) => {
    if (removed.has(index)) {
      return;
    }
    const out = { ...node };
    if (node.values) {
      out.values = relinkAll(node.values);
    }
    if (changed.has(index)) {
      out.flows = numbered((outputs.get(index) as Flow[]).map(relink));
    } else if (node.flows) {
      out.flows = relinkAll(node.flows);
    }
    nodes.push(out);
  });
  return { graph: { ...graph, nodes }, nodeMap };
}

// Socket ids whose UTF-16 order is the list order: "0".."9", or "00".."10" when
// there are more than ten ("10" sorts before "2").
function numbered(flows: Flow[]): Record<string, Flow> {
  const width = String(flows.length - 1).length;
  return Object.fromEntries(flows.map((flow, i) => [String(i).padStart(width, "0"), flow]));
}
