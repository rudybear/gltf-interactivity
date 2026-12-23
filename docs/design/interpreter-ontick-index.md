# Remembering the event/onTick nodes between ticks

## Before

On every tick the interpreter visited every node of the graph to find the `event/onTick` ones:

```ts
runtime.graph.nodes.forEach((node, index) => {
  if ((runtime.graph.declarations[node.declaration]?.op ?? "") === "event/onTick") executeFlow(runtime, index);
});
```

On the 1553-node benchmark graph (one `event/onTick` node) that scan cost about 11 µs per tick,
more than a third of a whole tick in a small scene. A plain `for` loop instead of `forEach` did
not help: the cost is loading 1553 node objects, not the callback.

## Now

`onTickNodeList` keeps the list of `event/onTick` node indices (ascending, the order the scan
visited them) per runtime and returns it while it is still valid. The tick phase runs
`executeFlow` over that list.

The list is rebuilt, with the same scan as before, whenever any of these differ from the moment
it was built:

- the `runtime.graph.nodes` array (identity) or its length;
- the number of declarations, or the `op` of any declaration.

So these changes to a live graph are followed on the next tick, as before: replacing
`runtime.graph`, replacing the `nodes` or `declarations` arrays, appending or removing nodes,
and editing a declaration's `op` in place.

## The one difference

An edit *inside the same `nodes` array that keeps its length* is not seen until something else
rebuilds the list: assigning another node object to a slot, or changing the `declaration` index
of an existing node object in place. The scan followed those immediately; noticing them would
need the scan itself.

Why this is acceptable:

- the runtime already treats this as fixed: `event/receive` nodes are indexed once in
  `createRuntime` (`eventReceivers`), and `InteractivityRuntime` builds its event index once;
- `createRuntime` works on its own normalized copy of the `nodes` array, so a host editing the
  array it passed in was never seen;
- nothing in this repository (runtime, viewer, CLI, tests) edits a live graph this way, and
  `InteractivityRuntime` keeps the runtime private.

A host that does edit node slots in place can force a rebuild by assigning a new array:
`runtime.graph.nodes = [...runtime.graph.nodes]`.

Unchanged: the order of activation, the tick bookkeeping around the phase (`lastTickDelta`,
`tickCount`), that a zero delta activates nothing, and that a malformed node (an `undefined`
slot) throws on every tick until repaired (the list is only remembered after a complete scan).

## Tests

`packages/runtime/test/ontick-index.test.ts`: order and repetition; zero delta; graphs without
onTick nodes; two runtimes; every followed change listed above; the malformed node; and the two
edits that are not followed, pinned as the documented limit. All but those two limit tests also
pass on the scanning interpreter (commit 8e57102).

## Measurement

`GUARDIAN-BASELINE.md`, "Step 2".
