# Extension Object Model templates

`pointer/get|set|interpolate` and `KHR_animation_pointer` channels are gated by
the glTF Object Model: a pointer that matches no Object Model template is
invalid (`pointer/get` -> `isValid` false, `pointer/set` / `pointer/interpolate`
-> `err`), a template's type must equal the configured type, and read-only
templates reject writes. The built-in table is
`packages/kernel/src/object-model-table.ts` (generated into the Lua / Python /
C# / GDScript runtimes by `scripts/gen-om-table.mjs`, `--check` in CI).

## Who owns which rows

- Ratified KHR extensions (`KHR_lights_punctual`, `KHR_texture_transform`,
  `KHR_materials_*`, `KHR_node_visibility` / `selectability` / `hoverability`,
  ...) live in the built-in table. Add them there and re-run the generator.
- Draft or vendor extensions (for example `KHR_audio_emitter` and
  `KHR_audio_graph`, whose Object Model sections are still drafts) are NOT in
  the built-in table. The host that understands the extension supplies its
  rows. Anything not in the built-in table or the host's rows stays invalid.

## Row shape

```ts
type OmExtensionRow = {
  template: string;             // "/extensions/KHR_audio_emitter/sources/{}/gain" ({} or [] = array index)
  type: "bool" | "int" | "float" | "float2" | "float3" | "float4" | "float4x4" | "ref";
  access: "rw" | "ro";
  extension: string;            // owning extension name (may come from the registration instead)
};
```

Rules (checked when rows are registered; a bad row rejects the whole batch):

- the template must contain `/extensions/<extension>/`;
- it may not shadow a built-in template or another extension's row;
- `KHR_interactivity` rows are refused (virtual pointers belong to the runtime);
- `float[]` is not allowed (never readable/writable, as in the built-in table).

Registered rows behave exactly like built-in rows: array indices must be in
range, the Object Model type must equal the node's configured type, `ro` rows
reject `pointer/set` / `pointer/interpolate`, `.length` rows are always
defined. A `ref`-typed registered row resolves to the addressed collection
element only (`.../things/{}`); other `ref` properties of extensions need a
built-in rule. Like every pointer, a registered property that is absent from
the asset reads as invalid, but may be written when its enclosing objects exist.

## API (TypeScript)

Instance-scoped (preferred; no global state):

```ts
import { InteractivityRuntime, createRuntime } from "@gltfi/runtime";
import { createEngine } from "@gltfi/runtime-lib";

new InteractivityRuntime(graph, gltf, bin, { objectModelExtensions: rows });
createRuntime(graph, gltf, { objectModelExtensions: rows });
createEngine(setup)({ gltf, objectModelExtensions: rows });
```

`objectModelExtensions` takes a row array (compiled once per runtime) or an
`ObjectModelRegistry` (`createObjectModelRegistry(rows)`, with `register`,
`unregister(extension)`, `clear`, `entries`). Two runtimes never share rows
unless they are given the same registry.

Process-wide (opt-in, for hosts that cannot thread options):
`registerObjectModelTemplates(rows, { extension })` adds rows to the default
registry and returns an unregister function; `unregisterObjectModelTemplates(extension)`
removes them. The default registry is consulted only when no
`objectModelExtensions` option is given, and is empty unless a host fills it.

Lower-level kernel entry points take an optional trailing registry:
`lookupObjectModelPointer`, `resolveObjectModelEntry`, `canWritePointer`,
`gateObjectModelGet`, and `AccessorHost.objectModelExtensions` for animation
pointer channels.

## Validator

`validateGraphPointers(graph, gltf, graphIndex?, { objectModelExtensions })`
(re-exported by `@gltfi/verify`, which also re-exports `createObjectModelRegistry`
and the row types) is the opt-in, asset-aware pass. When `objectModelExtensions`
(or `checkObjectModel: true`) is given it matches every `pointer/*` template against
the built-in table plus the rows and reports:

| Code | Severity | Meaning |
| --- | --- | --- |
| `GV173` | warning | the template matches no Object Model template; it is invalid at runtime |
| `GV174` | error | the configured `type` differs from the matched template's type |
| `GV175` | warning | `pointer/set` / `pointer/interpolate` targets a read-only template |

Without the option the pass behaves as before (only the glTF 2.1 checks
`GV170`-`GV172`). The plain graph validator (`validateGraph`, `validateExtension`)
checks pointer-template syntax only, as the specification does, so it needs no rows.

## Other runtimes

Parallel option, same row shape (type names `template`, `type`, `access`,
`extension`), per engine instance, no static state:

| Runtime | Option |
| --- | --- |
| Lua | `CreateEngine(setup)({ ..., objectModelExtensions = { {template=..., type=..., access=..., extension=...}, ... } })`; malformed rows raise an error |
| Python | `Engine(setup, ..., object_model_extensions=[{"template": ..., ...}])`; malformed rows raise `ValueError` |
| C# | `new Engine(gltf, bin, seed, objectModelExtensions)` with `Pointer.OmExtensionRow` records; malformed rows throw `ArgumentException` |
| GDScript | `Engine.new(gltf, bin, seed, cb, camera, object_model_extensions)` with an Array of Dictionaries; GDScript has no exceptions, so a malformed row calls `push_error` and NOTHING is registered |

The four test harnesses accept the same rows as an optional
`object_model_extensions` field of the `load` request (used by the parity tests).
The generated built-in table is untouched; extension rows are never written to
the generated blocks, so `gen-om-table.mjs --check` is unaffected.

Compiled-module caveat: a document's animation plan is cached per loaded
document, so a given glTF object must not be shared between engines with
different `objectModelExtensions`. Every runtime in this repo clones or owns its
document per engine, so this only matters for hand-built hosts.
