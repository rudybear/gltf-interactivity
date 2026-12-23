# Interpreter cycle guard without per-evaluation allocation

## What the guard is for

`evaluateValue` protects against a value that depends on itself: a `(node, socket)` pair that is
requested while it is still being computed reads as the float default. A valid graph cannot
contain such a cycle (value links must point to earlier nodes), but the interpreter also runs
graphs that were not validated (`validate: false`), so the guard stays.

## Before

Every flow-node activation created a `Set<string>`; every evaluation built the key
`` `${nodeId}:${socket}` ``, tested it, added it and deleted it again. On the benchmark graph
that was 23 to 55 Sets and 32 to 104 key strings per tick, for a check that can never fire in a
valid graph.

## Now

The pairs in progress are kept in three module-level arrays, `EVAL_IDS`, `EVAL_SOCKETS` and
`EVAL_NOT_LOWER`, used as a stack. The stack *depth* is not stored: it is passed down by value.
The `stack` argument that `getInput`, `getInputOptional`, `handlePointerGet/Set/Interpolate`
and `evaluateValue` already threaded through is now that depth (a number) instead of the Set:
0 at a flow node, and inside an evaluation the depth for that node's own input reads.

Consequences:

- **Same scope as the Set.** A flow node passes 0, so it starts with an empty guard exactly as
  it did with a new `Set`.
- **Nothing to undo.** An evaluation that returns or throws leaves no state behind: its slots
  lie at or above the depth of whoever runs next and are overwritten before they are read.
- **No extra stack frames, no larger frame.** The entry work is in `evalEnter`, which returns
  before the recursion continues. Recursion capacity was measured before and after
  (`bench/max-depth.mjs`): longest flow chain 863 → 863 nodes, longest value chain 493 → 494.
- **Same test.** When a search is needed it compares the same `` `${id}:${socket}` `` strings
  the Set held, so unusual inputs (string indices, missing sockets) compare as before.

### When the search is skipped

Call the move from one stack entry to the next (or to the pair about to be entered) a *step*.
If the pair about to be entered were already at position `i`, the node indices along the steps
from `i` onward would have to come back to where they started. That is impossible if every one
of those steps goes to a strictly lower index. So: if no step so far was "not lower"
(`EVAL_NOT_LOWER[depth - 1] === 0`) and the new step is lower too, the pair cannot be in
progress and nothing is searched.

A step counts as lower only when both indices are numbers and `to < from`. Equal, higher, `NaN`
or non-number indices are "not lower" and take the search. The first pair of a flow node is not
a step. In a validated graph every step is lower, so the guard costs three array stores.

### Why module-level arrays are sound

Evaluation is synchronous, and nothing reachable from `evaluateValue` activates a flow node or
calls the host (flows, the scheduler and the host callbacks `onPointerSet`, `onDirty`,
`onEventSent` are only reached from flow nodes, between input reads). So two evaluations are
never in progress at once, also not across runtimes or when a host callback re-enters
`executeFlow`. Anyone adding a host callback *inside* value evaluation must revisit this.

## What is not changed

The value cache and when it is emptied, the order of evaluation, every op's arithmetic, what a
cut cycle returns (float default), and all public types and exports.

## Tests

`packages/runtime/test/cycle-guard.test.ts` (run with `validate: false`): self-reference;
two-node cycle; a cycle closed by a lower step two steps after a forward link; the cut happens
exactly when the pair comes round, not a round later; the same node through another socket name
is a different pair; forward links, diamonds and repeated reads that are *not* cycles; 200-deep
backward and forward chains; an evaluation that throws half way; a flow node activated inside
another one; two runtimes interleaved through a host callback. Every expectation was also run
against the Set-based interpreter (commit 8e57102), and seven mutations of the new guard each
fail at least one test.

`bench/diff-interp.mjs` (not part of the test suite) compares this interpreter with a build of
an older commit on random, mostly invalid graphs.
