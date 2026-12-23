# Static graph mode (`staticGraph`) and `notifyGraphChanged`

## The question

On every tick the interpreter visits every node of the graph to find the `event/onTick` ones. On
the 1553-node benchmark graph (one such node) that costs about 11 µs per tick, more than a third
of a whole tick in a small scene. The obvious fix is to remember the list. Then what happens when
somebody edits the graph: can the runtime not update the list at that moment?

Not by itself. A graph is plain JavaScript objects and arrays, and
`graph.nodes[7].declaration = 0` runs no code of ours. The runtime could only find out by looking
at all nodes again, which is the cost to be removed. Checking just the remembered nodes is cheap
but misses the other direction, a node that *becomes* an `event/onTick` node. Wrapping the graph
in proxies would slow down every read of every node to speed up one scan.

So the one who edits has to say so, and whether a host can promise that is the host's decision.
That is an explicit mode, off by default.

## The two modes

| | default | `staticGraph: true` |
|---|---|---|
| The host's part | none | does not edit the graph without calling `notifyGraphChanged` afterwards |
| In-place edit of `runtime.graph`, unannounced | followed by the next node or tick that reads it | broken promise: some reads see it, anything precomputed does not |
| Edit followed by `notifyGraphChanged` | followed | followed: every index is rebuilt before the call returns |
| Behaviour while the promise is kept | reference | identical (gates below) |
| The runtime may precompute from the graph | no | yes |

The option is a contract, not a switch for one optimization. Today it buys one thing, the list of
`event/onTick` nodes (`RuntimeGraph.onTickNodes`); anything later that is derived from the graph
belongs under it and must be rebuilt by `notifyGraphChanged`.

```ts
const runtime = createRuntime(graph, gltf, { staticGraph: true });
runtime.graph.nodes[7].declaration = 0;
notifyGraphChanged(runtime);

const host = new InteractivityRuntime(graph, gltf, bin, { staticGraph: true });
graph.nodes.push(node);      // the object given to the constructor
host.notifyGraphChanged();
```

## What `notifyGraphChanged` does

`notifyGraphChanged(runtime: RuntimeGraph)`, for hosts that use the core directly and edit
`runtime.graph`: rebuilds the `event/receive` index and, in static mode, the `event/onTick` list.
The graph is taken as it is, like an in-place edit in the default mode: not validated, not
normalized.

`InteractivityRuntime.notifyGraphChanged()`, for hosts that have the wrapper: their graph is the
object passed to the constructor, of which the runtime holds a normalized copy. The method
validates that object again (unless `validate: false`), normalizes it again, installs it, and
rebuilds the same indices plus the wrapper's own event index. An invalid graph throws
`InteractivityValidationError` and leaves the runtime on what it had.

Both work in both modes. In the default mode they close a gap that was always there:
`event/receive` nodes (`createRuntime`) and the wrapper's event index have always been built once,
so nodes of those kinds added to a running graph were never picked up.

Kept, because it is run-time state and not derived from the graph: current values of the variables
(variables added at the end of `graph.variables` get their initial value), `sentEvents`, and node
state, delays and interpolations, which belong to a node *index*. Removing or reordering nodes or
variables therefore attaches that state to whatever has the index now; create a new runtime for
such edits. Call it between ticks, not from inside a host callback of a running flow.

## Not done

- **A debug check that reports unannounced edits.** The runtime has no diagnostics channel to
  report into while it runs (`getDiagnostics()` is a snapshot of counts), and a sound check is the
  full scan. The default mode is that check: if a host behaves differently with the option on, it
  edits the graph without saying so.
- **The compiled engines** (`runtime-lib`, Lua, Python, C#, GDScript) have no such mode: the graph
  is turned into code before they run and they never read it. After an edit, generate the engine
  again.
- `clearNodeOutputs` and the cycle guard (the two other per-tick savings) do not depend on the
  graph staying the same and are not under the option.

## Tests and gates

- `packages/runtime/test/static-graph.test.ts`: both modes activate the same nodes in the same
  order; eight kinds of edit, each followed at once in the default mode, and stale until announced
  in static mode; adding receivers, variables and handlers through both entry points; a refused
  invalid edit. The default-mode tests of edits also pass on the interpreter from before the
  index existed (commit 8e57102).
- `pnpm conf:interp-static`, `pnpm conf:interglb-static`, a static-mode runner in
  `pnpm conf:gltf21`, both UserInteractions assets in both modes, and `pnpm fuzz:static`, which
  compares the two modes node by node and bit by bit and the static mode with the compiled engine.

## Measurement

`GUARDIAN-BASELINE.md`, "Step 3".
