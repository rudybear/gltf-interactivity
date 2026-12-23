# glTF Interactivity ↔ Script

A bidirectional transpiler between glTF KHR_interactivity behavior graphs and constrained scripting-language subsets in **five languages — TypeScript, Lua, typed Python, C#, and GDScript** — with a spec-conformant interpreter, per-language compiled engines, a byte-preserving asset edit workflow (`gltfi extract`/`apply`), and a WebGPU viewer. Everything is gated on the official Khronos test suite (KhronosGroup/glTF-Test-Assets-Interactivity): the same graph decompiles to readable code in any of the five languages, executes there with full conformance, and compiles back to an equivalent graph.

Related projects: [gltf-interactivity-vscode](https://github.com/rudybear/gltf-interactivity-vscode) (VS Code graph visualization for .glb/.gltf) · [gltf-interactivity-three](https://github.com/rudybear/gltf-interactivity-three) (three.js engine adapter + conformance-gated demo, in progress).

## Status

Conformance gates against the official Khronos test assets (corpus pinned at `f99d9b6`, 158 tests; the TypeScript gates and every roundtrip gate pass, the four non-TS *compiled* runtimes are mid-port, see `docs/design/corpus-f99d9b6-port-notes.md`):

| Gate | Pipeline | Status |
|------|----------|--------|
| V1 Interpreter | graph → interpreter | **158/158** |
| V1 Interpreter, `staticGraph` mode | graph → interpreter with [`staticGraph: true`](docs/design/static-graph-mode.md) | **158/158** |
| V2 Compiled (TS) | graph → TypeScript → execute | **158/158** |
| V3 Roundtrip (TS) | graph → TypeScript → parse → graph′ → interpreter | **158/158** |
| V2 Compiled (Lua) | graph → Lua → execute (wasmoon) | **145/158** (runtime port pending) |
| V3 Roundtrip (Lua) | graph → Lua → parse → graph′ → interpreter | **158/158** |
| V2 Compiled (Python) | graph → typed Python → execute (CPython) | **148/158** (runtime port pending) |
| V3 Roundtrip (Python) | graph → Python → parse → graph′ → interpreter | **158/158** |
| V2 Compiled (C#) | graph → typed C# → execute (Roslyn/dotnet) | **147/158** (runtime port pending) |
| V3 Roundtrip (C#) | graph → C# → parse → graph′ → interpreter | **158/158** |
| V2 Compiled (GDScript) | graph → GDScript → execute (`godot --headless`) | **147/158** (runtime port pending) |
| V3 Roundtrip (GDScript) | graph → GDScript → parse → graph′ → interpreter | **158/158** |

The WebGPU viewer (`pnpm dev`) hosts both engines — `?engine=interpreter` (default) or `?engine=compiled` — with click-select and hover bubbling. `pnpm smoke` runs a headless render check (needs a real GPU; software WebGPU in sandboxes can't sustain the swap-chain). All five language backends — TypeScript (`emit-ts`/`parse-ts`/`runtime-lib`), Lua (`emit-lua`/`parse-lua`/`runtime-lua`, executed via wasmoon), typed Python (`emit-py`/`parse-py`/`runtime-py`, executed via CPython), typed C# (`emit-cs`/`parse-cs`/`runtime-cs`, compiled and executed via Roslyn/`dotnet`), and GDScript (`emit-gd`/`parse-gd`/`runtime-gd`, executed via a real `godot --headless` subprocess) — share one IR, one op registry, and one op-naming convention; cross-parser tests assert all five frontends produce identical IR. GDScript is the one backend with no language-native parser to reuse (Godot 4.3 exposes no public GDScript AST API), so `@gltfi/parse-gd` is a small hand-rolled, zero-dependency tokenizer/recursive-descent parser over exactly the subset `emit-gd` emits — see that package's own header for the (brief) `tree-sitter-gdscript` evaluation that led to this design, and `docs/diagnostics.md`'s `GG1xx` section for its diagnostic codes.

The V3 roundtrip gate above is execution equivalence (interpreter judges the re-imported/re-exported graph against the same oracle); `@gltfi/verify`'s `equivalentGraphs` additionally reports *structural* equivalence between the original and round-tripped graph as an informational signal (not a gate — see that package's header) — currently **136/158 EQUIV** after canonicalizing the three cosmetic divergence classes documented there (type-table ordering, flow/sequence nesting shape, int/float literal ambiguity); the remaining 22 are explained (cross-handler value materialization duplicating handler roots, or generic-`T` literal round-trip ambiguity) rather than left as unexplained noise.

A differential fuzzer (`pnpm fuzz`) generates small random graphs from a safe op pool and runs each one through both the interpreter and the compiled path, diffing final variable state — see "Fuzzing" below.

## Quickstart

```bash
pnpm install
pnpm fetch:assets
pnpm build
pnpm conf:interp
```

## CLI (`@gltfi/cli`, binary `gltfi`)

```bash
gltfi decompile <in.glb|in.gltf> [-o out.ts] [--js] [--graph N]   # graph -> TS/JS module + <out>.names.json sidecar
gltfi compile <in.ts> [-o out.gltf|out.glb] [--merge-into base.glb] # TS module -> standalone asset, or merged into base.glb
gltfi extract <in.glb|in.gltf> [-o out] [--lang ts|lua|py|cs|gd] [--graph N] [--force] # graph -> script in any of the five languages
gltfi apply <asset> <script> [--graph N] [--lang ts|lua|py|cs|gd] [--dry-run] [--backup] # script -> byte-preserving splice back into asset
gltfi optimize <asset> [--graph N] [--pass a,b] [--max-sequence-outputs N] [--dry-run] [--backup] # opt-in: smaller graph, same behaviour, in place
gltfi roundtrip <in.glb|in.gltf> [--graph N]                       # decompile -> compile in memory; equivalentGraphs + interpreter judge verdict
gltfi verify-equal <a.gltf|glb> <b.gltf|glb> [--graph-a N] [--graph-b N] # equivalentGraphs verdict with first-divergence path
gltfi conform <interp|compiled|roundtrip> [--filter x]             # thin wrapper spawning the corresponding conf: runner
```

Diagnostics from every stage print to stderr; see `docs/diagnostics.md` for what each code means. Run `gltfi --help` for the full usage summary. `packages/cli/test/cli.test.ts` exercises decompile/compile/roundtrip/verify-equal/conform against real corpus assets by invoking the built `dist/main.js` via `child_process`, so `pnpm build` must run before `pnpm test`.

### `extract`/`apply`: the byte-preserving edit workflow

`decompile`/`compile` round-trip through TypeScript only, and `compile --merge-into` fully
re-stringifies the target asset (floats reformat, unrecognized GLB chunks drop). `extract`/
`apply` are the safe "decompile a script out of a real asset, edit it, write it back" loop —
byte-identical outside the edited graph, and id-stable across the edit (every backend now
round-trips a variable's declared id, not just events' — see `docs/design/asset-editing.md`):

```bash
gltfi extract scene.glb --lang lua          # -> scene.lua, beside the asset
$EDITOR scene.lua
gltfi apply scene.glb scene.lua --backup    # splices graphs[0] back in; scene.glb.bak keeps the original
```

`apply` prints a stable report *before* writing anything — a declaration diff against the
asset's existing graph, `equivalentGraphs`'s structural verdict, an interpreter-judge PASS/FAIL
(reusing `roundtrip`'s own oracle-discovery convention) old vs. new, and the splice's byte
counts:

```
apply: parsed xor.lua (lua)
validate: OK
declarations vs graphs[0]:  variables[0]: initial false -> true
                            events: unchanged (3)
graph equivalence: EQUIV
interpreter judge: old PASS / new PASS
splice: extensions.KHR_interactivity.graphs[0] (12789 -> 10805 bytes)
wrote xor.glb (backup: xor.glb.bak)
```

`.cs` scripts need `dotnet` on `PATH` (`@gltfi/parse-cs`'s AST harness); `.py` scripts need
`python3`. Both are loaded lazily — only the language actually used ever spawns a subprocess.
`packages/cli/test/apply.test.ts` covers all five languages against a representative corpus
subset (`GLTFI_APPLY_FULL=1` runs the full ~145-asset corpus per language instead), plus
synthetic fixtures for an unrecognized GLB chunk, a UUID variable id, a no-interactivity asset,
and the `--dry-run`/`--backup` flags.

## Examples

[`examples/`](examples/README.md) has nine worked examples generated straight from the official Khronos conformance corpus (`pnpm gen:examples`) — flow control, math, variable interpolation, object-model pointers, custom events, and animation playback. Each example directory holds the same `KHR_interactivity` behavior graph as `graph.json` (raw extension JSON) *and* as `behavior.ts`/`behavior.lua`/`behavior.py`/`behavior.cs`/`behavior.gd` — all six decompiled from, and behaviorally equivalent to, one another; each script round-trips back to an equivalent graph (TS via `gltfi compile`; every language has a conformance-gated round-trip pipeline).

A taste — `flow/doN`'s counter loop as emitted to TypeScript (`examples/doN/behavior.ts`):

```ts
function proc49() {
  if (rt.doN(doN2, 2)) {
    V.counter2 = (V.counter2 + 1) | 0;
  }
}
```

See [`examples/README.md`](examples/README.md) for the full index and the same snippet in Lua and Python side by side.

## Fuzzing

```bash
pnpm fuzz                        # 200 graphs, fixed default seed
pnpm fuzz:static                 # same graphs, on event/onStart and event/onTick: interpreter default vs `staticGraph` mode vs compiled
pnpm fuzz:optimize               # randomly nested sequences: original vs @gltfi/optimize result (trace, variables, both modes) vs compiled
pnpm conf:optimized              # both corpora after @gltfi/optimize, on every runner
node packages/conformance/dist/fuzz.js --seed 42 --count 500
```

`packages/conformance/src/fuzz.ts` is a seeded differential fuzzer: it generates small (5-30 node) random KHR_interactivity graphs from a curated, registry-checked op pool (`math/*` including `random`, `flow/branch|sequence|for|while|switch` — loops always bounded by construction, never by relying on the interpreter's iteration safety cap — `variable/get|set`, `type/*`), then runs each graph through the interpreter (`@gltfi/runtime`) and the compiled path (`@gltfi/ir` → `@gltfi/emit-ts` → esbuild → `@gltfi/runtime-lib`) for a few ticks and diffs every variable's final value. On a mismatch (or a pipeline error), it writes the repro graph to `fuzz-failures/` and exits non-zero. This has already found and fixed two real bugs: `@gltfi/ir/import.ts` crashing on a `flow/switch`/`math/switch` with exactly one case (a config-array-collapsed-to-scalar bug), and the interpreter's `math/xor` always returning an `int`-typed result even for `bool` inputs.

## Packages

- **@gltfi/kernel**: Core types and utilities
- **@gltfi/gltf**: glTF format handling
- **@gltfi/runtime**: Spec-conformant interpreter runtime
- **@gltfi/ir**: Intermediate representation for behavior graphs
- **@gltfi/emit-ts**: Emit TypeScript code from IR
- **@gltfi/parse-ts**: Parse TypeScript to IR
- **@gltfi/runtime-lib**: Runtime support library
- **@gltfi/verify**: IR verification and validation
- **@gltfi/conformance**: Conformance test suite
- **@gltfi/cli**: Command-line interface
- **@gltfi/viewer**: WebGPU viewer (private)

## Docs

- [docs/diagnostics.md](docs/diagnostics.md) — every `GI`/`GIC`/`GV` diagnostic code, its meaning, and the spec rationale behind it.
- [docs/design/ir-and-transpiler.md](docs/design/ir-and-transpiler.md) — the IR's design principles and the graph ↔ IR ↔ TypeScript pivot.
- [docs/design/op-registry.md](docs/design/op-registry.md) — the kernel op registry's shape and conventions.
- [docs/design/asset-editing.md](docs/design/asset-editing.md) — `gltfi extract`/`gltfi apply`'s byte-preserving splice writer, the id round-trip contract, and the `compile --merge-into` deprecation note.
- [docs/design/graph-optimizer.md](docs/design/graph-optimizer.md) — `gltfi optimize` / `@gltfi/optimize`: what the opt-in passes rewrite, what they refuse, how the result is checked
- [docs/design/pointer-string-memo.md](docs/design/pointer-string-memo.md) — what the pointer read/write path memoizes (pure functions of the pointer text only) and why no write verdict is cached.
- [docs/design/interpreter-value-cache-gc.md](docs/design/interpreter-value-cache-gc.md) — why the interpreter empties its per-flow-node value cache by replacing the Map instead of `clear()` (garbage-collector behaviour), and how a host that holds the Map keeps seeing the live cache.
- [docs/design/interpreter-cycle-guard.md](docs/design/interpreter-cycle-guard.md) — how the interpreter detects value cycles without building a Set of key strings per flow node, and why that is the same guard.
- [docs/design/static-graph-mode.md](docs/design/static-graph-mode.md) — the interpreter's opt-in `staticGraph` option: the host promises to announce graph edits with `notifyGraphChanged`, and the runtime may precompute from the graph; what each mode guarantees.
- [docs/design/animation-playback.md](docs/design/animation-playback.md) — `animation/start|stop|stopAt` semantics per spec (infinite virtual timeline, state table, done-flow rules), the no-autoplay host rule, and this runtime's sampling gaps.
- [docs/spec-feedback/khr-interactivity-animation.md](docs/spec-feedback/khr-interactivity-animation.md) — filing-ready issues for Khronos on the spec's animation control section (text defects, underspecification, design gaps).

## License

MIT
