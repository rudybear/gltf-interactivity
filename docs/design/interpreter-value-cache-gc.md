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

While no host has looked at the cache, `clearNodeOutputs` replaces the Map by a new one instead of
calling `clear()`, and does nothing when it is already empty. A fresh Map has no predecessor
pointing at it, so the discarded cache stays young and dies young.

Nothing about *when* the cache is emptied changed: same four places, same order. Values are
never kept longer or shared more widely than before.

## What a host can observe

Nothing. `RuntimeGraph` is an exported type and `createRuntime` hands out the object, so a host
may keep a reference to `runtime.nodeOutputs` and expect to see the live cache in it. (None that
we know of does: this repository, gltf-studio, gltf-interactivity-three, gltf-interactivity-vscode
and gltf-unwrapped were searched.) A first version of this change simply replaced the Map, which
left such a reference stale. Now `nodeOutputs` is an accessor property, and the first read or
assignment from outside marks the cache as *seen*: from that moment the same Map stays in place and
is emptied with `clear()`, exactly as before the change. Replacing a Map nobody has a reference to
cannot be noticed.

So the saving needs no option and is not part of [static graph mode](static-graph-mode.md); a host
that inspects the cache pays the old garbage-collection price and nothing else. A debugger or
devtools that expands the runtime object counts as a read.

The interpreter reaches the cache through a non-enumerable symbol property. A shallow copy
(`{ ...runtime }`) carries `nodeOutputs` as a plain property and is adopted on first use, sharing
the Map with the original as it did before.

## Tests

`packages/runtime/test/value-cache.test.ts`: a value read twice by one flow node is computed
once (observable through `math/random`); two flow nodes get independent values; loop iterations
get independent values; the cache only ever holds the current flow node's values; an unseen cache
is never cleared in place; a held, assigned, copied or mid-flow-read Map stays the live cache. All
but the "never cleared in place" test also pass on the interpreter from before the change
(commit 8e57102).

## Measurement

`GUARDIAN-BASELINE.md`, "Step 2": the gain shows in the *sustained mean* per tick (one long
uninterrupted run, garbage collection included), not in the per-tick median.
