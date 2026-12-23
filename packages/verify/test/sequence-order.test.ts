// equivalentGraphs and the order in which flow/sequence and flow/multiGate use
// their outputs: ascending UTF-16 code units of the socket ids (spec "Socket
// Order"), not numeric order and not the text of the ids.
import { describe, expect, it } from "vitest";
import { equivalentGraphs, type VGraph } from "../src/index.js";

// event/onStart -> op { ids[k] -> variable/set v0 = values[k] }
function fan(op: string, ids: string[], values: number[]): VGraph {
  return {
    types: [{ signature: "int" }],
    variables: [{ type: 0, value: [0] }],
    declarations: [{ op: "event/onStart" }, { op }, { op: "variable/set" }],
    nodes: [
      { declaration: 0, flows: { out: { node: 1, socket: "in" } } },
      { declaration: 1, flows: Object.fromEntries(ids.map((id, k) => [id, { node: 2 + k, socket: "in" }])) },
      ...values.map((v) => ({ declaration: 2, configuration: { variables: { value: [0] } }, values: { "0": { type: 0, value: [v] } } }))
    ]
  } as unknown as VGraph;
}
const ELEVEN = Array.from({ length: 11 }, (_, i) => i);
const plain = ELEVEN.map(String);
const padded = plain.map((id) => id.padStart(2, "0"));

describe.each(["flow/sequence", "flow/multiGate"])("equivalentGraphs: output order of %s", (op) => {
  it("unpadded ids past ten are not the padded ones: \"10\" runs before \"2\"", () => {
    expect(equivalentGraphs(fan(op, plain, ELEVEN), fan(op, padded, ELEVEN)).equivalent).toBe(false);
    expect(equivalentGraphs(fan(op, plain, [0, 1, 3, 4, 5, 6, 7, 8, 9, 10, 2]), fan(op, padded, ELEVEN)).equivalent).toBe(true);
  });

  it("ids of any spelling compare by rank", () => {
    const three = [7, 8, 9];
    for (const ids of [["000", "001", "002"], ["s0", "s1", "s2"], ["A", "_", "a"], ["\u{1F855}", "\uFFFD", "\uFFFE"]]) {
      expect(equivalentGraphs(fan(op, ids, three), fan(op, ["0", "1", "2"], three))).toEqual({ equivalent: true });
      expect(equivalentGraphs(fan(op, ids, three), fan(op, ["0", "1", "2"], [7, 9, 8])).equivalent).toBe(false);
    }
  });

  it("outputs with non-numeric ids are not ignored", () => {
    expect(equivalentGraphs(fan(op, ["a", "b"], [1, 2]), fan(op, ["a", "b"], [1, 3])).equivalent).toBe(false);
    expect(equivalentGraphs(fan(op, ["a", "b"], [1, 2]), fan(op, ["a"], [1])).equivalent).toBe(false);
  });
});
