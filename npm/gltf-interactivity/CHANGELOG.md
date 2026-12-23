# Changelog

## Unreleased

- `equivalentGraphs` (`gltfi verify-equal`): outputs of `flow/sequence` and `flow/multiGate` are compared in the spec's Socket Order (UTF-16 code units of the ids). It used numeric order, so `"0"`..`"10"` passed for `"00"`..`"10"`, and it ignored sequence outputs with non-numeric ids.
- `spliceGraph` / `gltfi apply`: a literal `-0` is written as `-0`; it became `0`.
- New command `gltfi optimize`: rewrites a graph into a smaller one with the same behaviour, in place. First pass: `merge-sequences` (nested `flow/sequence` nodes become one). Opt-in; nothing else in the package uses it.

## 0.5.1 - 2026-12-03

- `@gltfi/ir`: a multi-variable `variable/set` imports with simultaneous semantics (spec l.3754-3760: every input is captured in a temporary before the first assignment) and a run of such assignments exports back to ONE multi-variable `variable/set` node; pointer template parameter ids are decoded (`[my~1index]` is the socket `my/index`) and re-encoded by `formatPointerTemplate`.
- `@gltfi/kernel`: `parsePointerTemplate` / `resolvePointerTemplate` decode escaped parameter ids, `canWritePointer` rejects `rotation` / `scale` of a matrix-only node, animation playback writes a matrix-only node's translation into its matrix and skips rotation / scale. `@gltfi/verify` resolves escaped ids through `@gltfi/ir`.
- Runtime fixes in the interpreter and every compiled runtime: see `@gltfi/runtime` 0.3.1 and `@gltfi/runtime-lib` 0.3.1.
- emit-lua / parse-lua: pointer template argument ids that are not Lua identifiers use the `["id"] = value` form.

- Object Model pointer fixes and KHR_animation_pointer playback for all runtimes (interpreter, TS, Lua, Python, C#, GDScript), see `@gltfi/runtime` 0.3.0; `pnpm gen:om-table` keeps their pointer table in sync with `@gltfi/kernel`.

## 0.5.0 - 2026-12-01

- glTF 2.1 Object Model pointers, `visible` animation channel, `asset/majorVersion|minorVersion` and `validateGraphPointers` (see `@gltfi/runtime` Unreleased); `gltfi apply` warns about gated 2.1 pointers (visible, emissiveStrength) in pre-2.1 assets (GV170) and rejects pointer type mismatches (GV171).
- **Spec alignment (KHR_interactivity @895b1e2):** the op registry now equals the spec (pinned by `packages/kernel/test/spec-conformance.test.ts`). Breaking behavior changes: `math/transform` is exactly vector-first float2*float2x2 / float3*float3x3 / float4*float4x4 (no float3*float4x4, no matrix-first); `math/mix` coefficient is component-wise and same type as `a`/`b`; `math/isNaN`/`isInf` take a scalar float; `math/length`/`normalize`/`dot` also accept scalar float; `math/slerp` is float2/float3 only (float4: `math/quatSlerp`); `math/matDecompose` has no `isValid` output; trig/hyperbolic/exp/log/sqrt/cbrt/pow/rad/deg/smoothStep reject matrices; `event/send`/`event/receive` payload sockets come only from the event declaration; `event/onSelect` has no `selectedNodeIndex` output and no `stopPropagation` configuration (use `event/stopPropagation`, which now cancels select/hover bubbling to ancestors); float2/float3 `vectorSlerp` follows the spec algorithms.
- Importer/exporter: an omitted flow-link `socket` defaults to `"in"` (also for queued `for`/`while` `completed` continuations); `-0` literals keep their sign in the CSE key; see `@gltfi/runtime-lib` 0.3.0 for the runtime fixes (clamp, inverse, quaternion ops, length).

## 0.4.2

- `gltf-interactivity/runtime` (`@gltfi/runtime` root) now also exports `assertValidExtension`, `assertValidGraph` and the `ActiveCameraProjection` type.
- Fix: `exportGraph` now writes `extension` on declarations of extension-owned ops (`event/onSelect` -> KHR_node_selectability, `event/onHoverIn`/`event/onHoverOut` -> KHR_node_hoverability), so compiled scripts using `rt.onSelect`/`rt.onHoverIn`/`rt.onHoverOut` no longer trip validator warning GV127; the glTF container writer (`spliceGraph`, `gltfi compile`) adds those extensions to `extensionsUsed`.
- Fix: `InteractivityValidationError.message` is now assigned explicitly (own property) so it survives ES5 down-leveling; prefer `diagnostics` (`code`, `message`, `path`, `nodeIndex`) over parsing `message` to show reasons.

## 0.4.1

- Validation: clearer message when a pointer template parameter's value has the wrong type ([x] = int, {x} = ref), naming inline vs connected source.

## 0.4.0

- `gltf-interactivity/runtime` re-exports the new inter-asset `EventBus` / `joinEventBus` from `@gltfi/runtime`; `pnpm conf:interglb` covers the corpus `InterGlb/` tests.
- **Load-time validation and rejection** (spec "Validation"): the full Extension Object / Graph Object / Variable / Event / Declaration / Node / Inline Value validation algorithm (plus per-operation socket presence/type matching, configuration validity and pointer templates) is implemented once, in `@gltfi/kernel`, and used everywhere:
  - New `InteractivityValidationError` (`diagnostics` with `code`, `message`, `section`, `path`, `nodeIndex`, `outcome: "rejectGraph" | "rejectExtension"`; `scope: "graph" | "extension"`), exported from `gltf-interactivity/ir`, `/verify` and `/runtime`.
  - `importGraph` (and so every compiled backend: TS / Lua / Python / C# / GDScript emit from validated IR) throws it for an invalid graph instead of importing it; pass `{ validate: false }` to opt out.
  - `resolveGraph`, `createRuntime` and `new InteractivityRuntime` reject invalid input (an invalid default graph or extension object rejects the whole extension, so no graph runs). See `@gltfi/runtime`.
  - `gltf-interactivity/verify`: `validateGraph` delegates to the same implementation (diagnostic codes unchanged where the rule is unchanged; new `section` / `path` / `outcome` fields) and gains `validateExtension(ext)`. Fixed false positives on valid assets (equal-declaration check ignored input sockets; flow `socket` is optional) and the previously missed extension-level rules.
  - New conformance gate `pnpm conf:invalid`: 187/187 cases of the Khronos `invalid/` corpus are rejected on every load path; the 158 valid assets and the 17 Models validate cleanly.
- `exportGraph` now emits spec-valid JSON: empty `types` / `variables` / `events` / `declarations` / `nodes` arrays and empty configuration arrays (e.g. a switch with no cases) are omitted. (`GraphJson` members are optional accordingly.) A self-rescheduling proc (an async `done` continuation that re-enters its own or another in-progress proc) no longer exports a flow back-edge (the spec forbids flow cycles): the re-entry is lowered to a private custom event (`event/send` to a `_gltfi_loop_<proc>_<n>` event whose `event/receive` roots the proc), so every exported graph passes load-time validation.

## 0.3.0

Packaging changes (the 0.2.0 install footprint was dominated by `ts-morph`/`typescript`, even for consumers that only use the runtime, IR or verifier).

- `ts-morph` (^23.0.0) and `luaparse` (^0.3.1) are now **optional peer dependencies** instead of dependencies. Install them only to parse TypeScript / Lua (`./parse/ts`, `./parse/lua`, and the CLI's `compile`, `apply`, `roundtrip` with those languages). No entry other than `./parse/ts` / `./parse/lua` loads them; the build fails if that ever changes.
- The CLI prints a friendly "needs the optional peer dependency" message (exit 1, no stack trace) when a parser peer is missing; the TypeScript parser is now loaded lazily.
- `./runtime` and `./runtime/node` are now thin re-exports of the new regular dependency `@gltfi/runtime` (^0.1.1). The CLI and conformance adapter use it too, so exactly one interpreter implementation is installed. `InteractivityRuntime` from `gltf-interactivity/runtime` is identical to the one from `@gltfi/runtime`.
- Added classic `main` and top-level `types` fields (keeping `exports`).
- Front-end fixes (all five languages: TS, Lua, Python, C#, GDScript):
  - Inequality (`!==`, `~=`, `!=`) is lowered as `math/not(math/eq(a, b))` with the correct operand type. It was lowered as a bool `math/xor`, so `x !== 3` computed `x xor true`. Emitters no longer print bool `math/xor` as an inequality operator (`m.xor(a, b)`).
  - Pointer templates: `{name}` parameters take a ref and `[name]` an int; a mismatch is now a compile error (GI131 / GL131 / GP131 / GC131 / GG131) with a hint instead of a silent no-write.
  - `rt.vars(...)` / `rt.events(...)` (and the Lua/Python/C#/GDScript equivalents) may be omitted when empty.
- GIscript: block-scoped temps (GI190 no longer fires for same-named temps in different blocks); `params.<field>` works in `onSelect` / `onHoverIn` / `onHoverOut` handlers, and using the whole params object is error GI132.
- **Breaking:** `exportGraph` writes the variable's user-facing name as `name` instead of `id` (`importGraph` reads `name ?? id`). Consumers that read `variables[i].id` from exported graphs must read `name ?? id`.
- Corpus upgrade to Khronos f99d9b6 (158 tests): omitted literal values, invalid configuration, unsupported-extension ops, event value sockets beyond the standard four, exact `-0` and denormal literals in emitters/parsers, variable `name` (reads `name ?? id`, writes `name`). Runtime semantics: see @gltfi/runtime 0.1.1.

## 0.2.0

- Runtime tolerates omitted graph arrays and honors `KHR_interactivity.graph`.
