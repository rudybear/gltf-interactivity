# glTF 2.1 draft — upstream feedback (DRAFT, not posted)

Issue drafts for KhronosGroup/glTF `draft-2.1`, collected while implementing the draft at
commit `895b1e2` across six codebases (gltf-interactivity TS/Lua/Python/C#/GDScript runtimes,
@gltfi/three-adapter, gltf-webgpu, Lux C++/Rust/Python/WebGPU loaders, glTFWorldModel
exporter, VS Code extension). Line numbers refer to `specification/2.1/Specification.adoc`
at that commit. Nothing here has been filed; filing needs the repository owner's approval.

Each entry: problem → what we implemented → proposed resolution.

## A. Schema / Object Model consistency

### A1. Promoted properties missing from the schemas
`node.visible` (Visibility, l.1056) and `material.emissiveStrength` (Emissive, l.3066) are
normative in prose but absent from `schema/node.schema.json` / `schema/material.schema.json`.
Implemented: prose names, `visible` bool default `true`, `emissiveStrength` number default `1`.
Proposal: add both to the schemas (with `minimum: 0` for `emissiveStrength`).

### A2. Object Model lacks core pointers for promoted properties
`ObjectModel.adoc` lists `/nodes/{}/extensions/KHR_node_visibility/visible` and
`/materials/{}/extensions/KHR_materials_emissive_strength/emissiveStrength`, but no core
`/nodes/{}/visible` or `/materials/{}/emissiveStrength`, so core 2.1 assets cannot animate
(`KHR_animation_pointer`) or script (`KHR_interactivity`) them.
Implemented: both as mutable core pointers, resolvable only when `minVersion >= 2.1`.
Proposal: add the two rows to Core Pointers, noting the minVersion condition.

### A3. Core and extension forms present together
An asset can carry both `visible` and `KHR_node_visibility.visible` (likewise emissive
strength). Precedence is undefined. Implemented: visibility = core AND extension;
emissive strength = core value wins. Proposal: state that when `minVersion >= 2.1` the core
property is authoritative and the extension SHOULD NOT also be present (or define AND).

### A4. Gating of Object Model pointers for unconditional 2.1 structures
Promoted features are gated on `minVersion` but shapes / `boundingVolume` / `files` /
`externalAssets` are not. It is unclear whether their pointers exist in an asset with
`version: "2.1"` and no `minVersion`. Implemented: they resolve whenever the JSON exists.
Proposal: one sentence in Object Model Basics.

### A5. Defaults for absent parent objects
Object Model rule 2 ("undefined properties with defaults are considered defined") does not
say whether `/nodes/{}/boundingVolume/translation` resolves when the node has no
`boundingVolume`. Plane `sizeX`/`sizeZ` have no default at all. Implemented: absent object →
pointer invalid; plane sizes invalid until present. Proposal: clarify.

### A6. `uniqueIds` not reachable from the Object Model
Unique IDs (l.746) exist for external references, but there is no pointer form and IDs in a
nested external asset are not addressable from the parent. Proposal: say whether UIDs are
intentionally file-scoped, and whether a composed scene can address nested UIDs.

## B. GLB v3

### B1. Implicit buffer 0 vs. non-JSON-first GLBv3
GLB-stored Buffer (l.1175ff) says the implicit buffer-0 BIN chunk is "at chunk index 1,
immediately following the JSON chunk at chunk index 0", but GLBv3 allows non-JSON chunks
before the main JSON (Chunks, ~l.4330). Implemented: implicit buffer 0 = chunk index 1 and
must be BIN; non-JSON-first files must use explicit `buffer.chunk`. Proposal: state that the
implicit rule only applies when the main JSON is chunk 0.

### B2. Trailing padding after the last chunk
Padding is required only "when another chunk follows" (~l.4262). Whether 1–7 trailing bytes
after the last chunk (included in the header `length`) are allowed is unspecified.
Implemented: accepted and preserved on rewrite. Proposal: explicitly allow or forbid.

### B3. A `files` entry pointing at the main JSON chunk
File References (l.3929) forbid it ("MUST NOT be the first JSON chunk"), but "first JSON
chunk" vs "main JSON chunk" differ when a non-JSON chunk precedes it. Proposal: say "main
glTF JSON chunk".

## C. Animation

### C1. `visible` channel encoding through `KHR_animation_pointer`
Core `visible` channels use a uint8 SCALAR output with STEP (l.3566). For 2.0 down-levelling
to `KHR_animation_pointer` targeting the bool `KHR_node_visibility/visible` pointer, the
accepted output encoding for bool pointers is unspecified. Proposal: define bool pointer
animation output (uint8, nonzero = true, STEP-only) in the Object Model or
`KHR_animation_pointer`.

## D. Versioning

### D1. `version: "2.1"` without `minVersion`
Promoted features apply only when "the asset's minimum version is >= 2.1". An asset with
`version: "2.1"` and no `minVersion` therefore cannot use `visible` etc. even with a 2.1
client. Implemented literally (with a validator warning). Proposal: confirm intent and add a
note recommending `minVersion` whenever promoted core properties are used; also say whether
writers should set `minVersion` when only unconditional 2.1 structures are used.

### D2. `KHR_interactivity` asset version pointers
`/extensions/KHR_interactivity/asset/majorVersion|minorVersion` report the engine's
supported glTF version. With 2.1 a graph cannot distinguish "engine supports 2.1" from
"this asset opted into 2.1 features". Implemented: 2/1 only when `minVersion >= 2.1`.
Proposal: clarify in KHR_interactivity (asset-independent vs asset-dependent).

## E. External assets / files

### E1. Alias matching and scope
File aliases (l.3929ff): unspecified whether an alias matches the raw `uri` string or the
resolved URI, and whether aliases declared by a parent apply to grandchildren.
Implemented: exact raw-string match; aliases apply only to the declaring file's direct
nested asset. Proposal: specify both.

### E2. Behaviour (interactivity, animation, physics) inside external assets
The spec defines scene-graph instancing only. For nested assets carrying
`KHR_interactivity`, `KHR_animation_pointer` or physics, it is undefined whether each
instance runs its own graph/animations, what pointers resolve against, and whether events
cross asset boundaries. Implemented (@gltfi/three-adapter 0.2.0): one interactivity engine per
instantiated copy, pointers resolve against the nested asset's own JSON, public custom events
shared on one event bus. (gltf-webgpu and Lux flatten nested scene graphs and do not run
nested graphs/animations.) Proposal: at least a non-normative note; ideally an extension.

### E3. External asset cycles
No statement that reference cycles are invalid. Implemented: loaders detect and refuse.
Proposal: "The graph of external asset references MUST be acyclic."

## F. Shapes and bounding volumes

### F1. Bounding volume shape types vs open `shape.type`
Bounding volumes allow `box`/`sphere` "and extension types" (l.1130), while `shape.type` is an
open string. Implemented: non-built-in types rejected unless an extension is recognised.
Proposal: clarify how an extension declares a shape type usable for bounding volumes.

### F2. Core `shapes` vs `KHR_implicit_shapes` / `KHR_physics_rigid_bodies`
It is unspecified whether a physics collider's `geometry.shape` indexes the core `shapes`
array in a 2.1 asset or the extension's array, and whether the two are aliases. Colliders
have no TRS offset, while bounding volumes do (world-model use case, gap G7).
Implemented (glTFWorldModel): both arrays emitted with identical indices. Proposal: define the
2.1 relationship (ideally: extensions reference core `shapes`).

## G. Accessors

### G1. Wider component types and animation inputs
float64/int64 are defined (Accessor Components) but animation sampler inputs stay float32, so
float64 time series (simulation, sensor data) cannot share a time axis with pose animation.
Proposal: consider allowing float64 animation inputs under minVersion 2.1, or state the
rationale.

## H. Related extensions

### H1. KHR_audio_emitter could reuse `files`
Audio clips currently carry their own `uri`/`bufferView`/`mimeType`; 2.1 `files` gives a
unified mechanism (with aliases). Proposal for the audio extension authors: allow
`source.file` referencing `files` in 2.1 assets.
