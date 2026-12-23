# Pointer-string memoization (@gltfi/kernel `pointer-memo.ts`)

## Problem

`pointer/set` is the most executed side-effecting operation of a typical graph: every animated
property is one write per tick. Before this change each write re-derived, from the pointer text,
things that never change for that text:

- `handlePointerSet` parsed the pointer template and rebuilt the resolved pointer (split on `/`,
  join) even when the pointer has no template parameters;
- `canWritePointer` (spec pointer/set step 4) split the pointer, matched it against the glTF 2.1
  core pointers, built its Object Model shape, tested it against a regular expression, and built
  every prefix string (`/nodes`, `/nodes/6`, ...);
- each prefix was then resolved through `resolvePointerValue`, which split and decoded its own
  argument again; `setPointerValue` split and decoded once more.

On the benchmark asset (`unwrapped.glb`, 1553 nodes, 4 to 20 writes per idle tick) this string
work was the largest single cost of the interpreter, larger than evaluating the graph.

## What is memoized

Only **pure functions of the pointer text**:

| Memo | Key | Value |
|------|-----|-------|
| `pointerTokens` | pointer | non-empty raw segments |
| `decodedPointerTokens` | pointer | segments with `~1`, `~0` decoded |
| `pointerTemplateParams` | pointer template | its `[int]` / `{ref}` parameters |
| `omShape`, `isExtrasPointer`, `isReadOnlyPointer` | resolved pointer | shape string / flags |
| glTF 2.1 core pointer parse (`object-model-21.ts`) | resolved pointer | which core pointer it is, or none |
| `canWritePointer`'s write plan | resolved pointer | read-only flag, core-2.1 info, extras flag, TRS node index, the prefixes that must exist and which of them are optional |

In the interpreter, a pointer whose template has no parameters is used as its own resolved
pointer (`resolvePointerTemplate` would return the same string).

## What is deliberately not memoized

Anything that depends on state. In particular **the verdict of `canWritePointer` is not cached**.
On every write, in the same order as before:

- the Object Model registry lookup (`registry.lookup(shape)`), so templates registered or
  unregistered at run time apply to the very next write;
- index-range checks against the live arrays, the static-`matrix` rule, existence of every
  prefix, and the type of the value currently stored;
- the glTF 2.1 gate (`asset.minVersion`);
- the write itself, the host callback (`onPointerSet`), dirty marking, and the kill of an
  in-flight `pointer/interpolate` on the same pointer.

A verdict cache was measured in the analysis that preceded this change and is somewhat faster
again, but it needs an invalidation rule for every way the document can change (graph writes,
interpolation writes, sampled animation, morph-target weights that depend on which mesh a node
references, a host editing `RuntimeGraph.gltf`, registry edits). This design needs none.

## Invalidation rule

There is none, by construction: a memoized value is determined by its key. The memos are
process-wide and shared by all runtimes, which is sound for the same reason. Adding a memo whose
value depends on anything else breaks this document; `pointer-memo.ts` states the rule at the
top.

Cached arrays and objects are frozen. The public `parsePointerTemplate` and `core21PointerInfo`
keep returning fresh objects, so existing callers that mutate their result are unaffected; hot
paths use `pointerTemplateParams` and the internal plan.

## Memory

Resolved pointers can contain run-time indices, so keys are not bounded by the graph. Each memo
holds at most `POINTER_MEMO_LIMIT` (4096) entries and is emptied when a miss would exceed that.
`clearPointerMemos()` empties all of them; it is never required for correctness.

## Scope

- Interpreter (`packages/runtime`): `pointer/set`, `pointer/get`, `pointer/interpolate` and the
  scheduler's interpolation writes all go through the memoized token and plan helpers.
- Compiled TypeScript engine (`packages/runtime-lib`): shares the kernel half and uses the
  memoized tokens in its own resolver.
- The Lua, Python, C# and GDScript runtimes are untouched. No semantics changed, so nothing has
  to be ported; the same idea could be applied there later.
- No graph, IR, emitter, parser or exporter change. No public API removed or changed; added
  kernel exports: `memoizeByString`, `pointerTokens`, `decodedPointerTokens`,
  `pointerTemplateParams`, `clearPointerMemos`, `pointerMemoSize`, `POINTER_MEMO_LIMIT`.

## Tests

- `packages/kernel/test/pointer-memo.test.ts`: memo mechanics and bound; memoized helpers equal
  reference copies of the previous string code; `canWritePointer` follows a document and a
  registry that change under a warm memo; two documents / two registries never share a verdict.
- `packages/runtime/test/pointer-memo.test.ts`: the same at graph level (out vs err per tick
  while the JSON or the registry changes), err every time for invalid targets, no dropped
  writes, interpolation kill on every cycle.
- `packages/runtime-lib/test/pointer-memo.test.ts`: registry changes, err, kill and host
  notification for the compiled engine.

A deliberately wrong variant (a verdict cache keyed by pointer and type) was tried against these
tests: 19 of them fail.

## Measured effect

Interpreter, `unwrapped.glb`, median per 60 Hz tick, one pinned core: see `GUARDIAN-BASELINE.md`
"Step 1" for the before/after table.
