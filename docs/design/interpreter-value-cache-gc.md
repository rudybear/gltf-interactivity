# Interpreter value cache and the garbage collector

## What the cache is

KHR_interactivity caches the output values of pure nodes only until the next flow node
executes. The interpreter keeps that cache in `RuntimeGraph.nodeOutputs`
(`Map<nodeId, Map<socket, Value>>`) and empties it at the start of every flow-node activation
(and between loop iterations).

## The problem

It was emptied with `Map.prototype.clear()`. In V8, `clear()` allocates a fresh backing table
and leaves the old table holding a pointer to the new one (so live iterators can follow). The
cache Map itself is long-lived, so sooner or later one of its discarded tables has been promoted
to the old generation. From then on:

1. that dead old-generation table points at its successor, which makes the successor look
   reachable to every young-generation collection (scavenge);
2. the successor therefore survives, is promoted, and points at *its* successor;
3. every table the cache ever had, together with the inner Maps and `Value`s it referenced,
   is promoted and only freed by the next full collection.

Almost everything the interpreter allocates per tick hangs off that chain. On the 1553-node
benchmark graph a scavenge took about 3 ms instead of about 0.1 ms, there was a full collection
roughly every 1300 ticks, and garbage collection was a third of total tick time in a long run.
Per-tick medians hide this, because the cost arrives as occasional long pauses.

## The change

`clearNodeOutputs` assigns a new `Map` to `runtime.nodeOutputs` instead of calling `clear()`,
and does nothing when the cache is already empty. A fresh Map has no predecessor pointing at
it, so the discarded cache stays young and dies young.

Nothing about *when* the cache is emptied changed: same four places, same order. Values are
never kept longer or shared more widely than before.

## What a host can observe

`RuntimeGraph.nodeOutputs` keeps its type but not its identity: it is a different `Map` after a
flow node that evaluated something. Code that captured the Map object once and reads it later
sees a stale cache; read `runtime.nodeOutputs` at the time of use. Nothing in this repository
captured it.

## Tests

`packages/runtime/test/value-cache.test.ts`: a value read twice by one flow node is computed
once (observable through `math/random`); two flow nodes get independent values; loop iterations
get independent values; the cache only ever holds the current flow node's values; the cache Map
is never cleared in place.

## Measurement

`GUARDIAN-BASELINE.md`, "Step 2": the gain shows in the *sustained mean* per tick (one long
uninterrupted run, garbage collection included), not in the per-tick median.
