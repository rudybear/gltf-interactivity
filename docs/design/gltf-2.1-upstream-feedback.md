# glTF 2.1 draft — upstream feedback (DRAFT, not posted)

Issue drafts for KhronosGroup/glTF `draft-2.1`, collected while implementing the draft at
commit `895b1e2` across six codebases (gltf-interactivity TS/Lua/Python/C#/GDScript runtimes,
@gltfi/three-adapter, gltf-webgpu, Lux C++/Rust/Python/WebGPU loaders, glTFWorldModel
exporter, VS Code extension). Filed with the repository owner's approval (see below).

**Filed 2026-12-02** (grouped by topic): A1–A3 → KhronosGroup/glTF#2740; A4–A5 → #2741; B1–B2 → #2742; E2 + A6 → #2743 (interactivity part overlaps open PR #2733); F1–F2 → #2744; G1 → #2745. H1 not filed (audio extension is outside this repository's 2.1 draft). A1 is a known gap: #2721 explicitly left schema updates out.

**Verified 2026-12-01** against the spec text at `895b1e2` (still the branch head that day).
Line numbers: `S` = `specification/2.1/Specification.adoc`, `OM` =
`specification/2.1/ObjectModel.adoc`, `AP` = `extensions/2.0/Khronos/KHR_animation_pointer/README.md`,
`KI` = KHR_interactivity spec. Each entry has a verdict:

- **Open**: the spec does not answer it; worth filing.
- **Partly answered**: refined to the part that is still open.
- **Withdrawn**: the spec already answers it (kept for the record, not to be filed).

Each entry: problem → what we implemented → proposed resolution.

## A. Schema / Object Model consistency

### A1. Promoted properties missing from the schemas — **Open**
`node.visible` (Visibility, S l.1056–1092) and `material.emissiveStrength` (S l.3066–3090)
are normative in prose but absent from `schema/node.schema.json` /
`schema/material.schema.json`. Inconsistently, `animation.channel.target.schema.json`
*does* list `"visible"` as a path. Implemented: prose names, `visible` bool default `true`,
`emissiveStrength` number default `1`. Proposal: add both to the schemas (with
`minimum: 0` for `emissiveStrength`).

### A2. Object Model lacks core pointers for promoted properties — **Open**
OM lists `/nodes/{}/extensions/KHR_node_visibility/visible` (OM l.534) and
`/materials/{}/extensions/KHR_materials_emissive_strength/emissiveStrength` (OM l.396), but no
core `/nodes/{}/visible` or `/materials/{}/emissiveStrength`. Core animation channels can
target `visible` (S l.3566), but `KHR_animation_pointer` and `KHR_interactivity` cannot reach
either core property, and `emissiveStrength` is not animatable at all without the extension.
Implemented: both as mutable core pointers, resolvable only when `minVersion >= 2.1`.
Proposal: add the two rows to Core Pointers, noting the minVersion condition.

### A3. Core and extension forms present together — **Open**
S l.1065 / l.3073 call the extensions "functionally equivalent" alternatives, but say nothing
about an asset carrying both `visible` and `KHR_node_visibility.visible` (likewise emissive
strength). Implemented: visibility = core AND extension; emissive strength = core value wins.
Proposal: state that when `minVersion >= 2.1` the core property is authoritative and the
extension SHOULD NOT also be present (or define AND).

### A4. Gating of Object Model pointers for unconditional 2.1 structures — **Open**
Promoted features are gated on `minVersion`, but shapes / `boundingVolume` / `files` /
`externalAssets` are not. OM never mentions minVersion, so it is unclear whether their
pointers (OM l.191–208, 242–273) exist in an asset with `version: "2.1"` and no `minVersion`.
Implemented: they resolve whenever the JSON exists. Proposal: one sentence in Object Model
Basics.

### A5. Defaults under an absent parent object — **Partly answered**
`AP` l.43 already says a property with a default is defined only "if its enclosing object is
present", which answers `/nodes/{}/boundingVolume/translation` on a node with no
`boundingVolume` (not defined). OM rule 2 (OM l.122) lacks that qualifier, though, and OM is
what `KHR_interactivity` uses. Plane `sizeX`/`sizeZ` have no JSON default; the schema says
absent means infinite. Implemented: absent enclosing object → pointer invalid; absent plane
size → pointer invalid. Proposal: copy the enclosing-object qualifier into OM rule 2, and say
whether an absent plane size reads as +Infinity or as undefined.

### A6. Nested unique IDs — **Partly answered**
S l.748 and l.797 make UIDs explicitly *file-unique* and meant for external references, so
scope is settled. Still open: there is no pointer or reference syntax for a UID, and no way for
a parent to address a UID inside a nested external asset. Proposal: say whether a composed
scene can reference nested UIDs, and if so how (e.g. external-asset index + UID).

## B. GLB v3

### B1. Implicit buffer 0 vs. non-JSON-first GLBv3 — **Open**
S l.1181 requires the implicit buffer-0 BIN chunk to be "at chunk index 1, immediately
following the JSON chunk at chunk index 0", but S l.4331 allows non-JSON chunks before the main
JSON in GLBv3. Implemented: implicit buffer 0 = chunk index 1 and must be BIN; non-JSON-first
files must use explicit `buffer.chunk`. Proposal: state that the implicit rule applies only when
the main JSON is chunk 0.

### B2. Trailing padding after the last chunk — **Open**
Padding is required only "when another chunk follows" (S l.4310). Whether 1–7 trailing bytes
after the last chunk (counted in the header `length`) are allowed is unspecified. Implemented:
accepted and preserved on rewrite. Proposal: explicitly allow or forbid.

### B3. ~~`files` entry pointing at the main JSON chunk~~ — **Withdrawn**
We read "first JSON chunk" (S l.3935) as possibly different from the main JSON chunk. S l.4331
defines the main JSON as "the first chunk that is a JSON chunk", so they are the same thing.

## C. Animation

### C1. ~~`visible` channel encoding through `KHR_animation_pointer`~~ — **Withdrawn**
`AP` l.100–102 already define it: bool outputs MUST be unsigned byte, 0 = false, non-zero =
true, STEP only. That matches what we implemented for down-levelling.

## D. Versioning

### D1. `version: "2.1"` without `minVersion` — **Withdrawn (minor note only)**
S l.1063 / l.1071 make the intent explicit: without `minVersion` implementations may ignore the
promoted properties, and the extensions are the alternative. Our validator warning stays. An
optional editorial note: whether writers should set `minVersion` when only unconditional 2.1
structures (files, shapes, externalAssets) are used.

### D2. ~~`KHR_interactivity` asset version pointers~~ — **Withdrawn; it was our bug**
`/extensions/KHR_interactivity/asset/majorVersion|minorVersion`: "Asset Capabilities" says
the value is the minimum of the asset's glTF version and the implementation's maximum
supported version. Implemented: `min(asset.version, 2.1)` (2/1 for `version >= 2.1`, else
2/0); `minVersion` is not involved. No spec change needed.

## E. External assets / files

### E1. ~~Alias matching and scope~~ — **Withdrawn**
S l.3937: an alias applies "when a resource URI exactly matches" (raw string), and "Aliases are
not inherited from the parent asset". Both match what we implemented.

### E2. Behaviour (interactivity, animation, physics) inside external assets — **Open**
The section (S l.3976–4063) defines scene-graph instancing only, plus an implementation note
that each referencing node behaves as if it instantiates distinct copies of the JSON objects.
It does not say whether nested `KHR_interactivity` graphs, animations (core or
`KHR_animation_pointer`) or physics run, what their pointers resolve against, or whether events
cross asset boundaries. Implemented (@gltfi/three-adapter 0.2.0): one interactivity engine per
instantiated copy (consistent with the "distinct copies" note), pointers resolve against the
nested asset's own JSON, public custom events shared on one event bus. gltf-webgpu and Lux
flatten nested scene graphs and do not run nested graphs/animations. Proposal: at least a
non-normative note; ideally an extension.

### E3. ~~External asset cycles~~ — **Withdrawn**
S l.3980: the recursively referenced set of assets "MUST NOT form a cycle".

## F. Shapes and bounding volumes

### F1. Bounding volume shape types vs. extension shape types — **Open (minor)**
S l.1125: `box`/`sphere` are supported and "Additional shape types MAY be allowed via
extensions". S l.4113 lets extensions define custom `type` values or use a built-in type as a
fallback. Unspecified: whether a bounding volume whose shape has an unknown custom type is
invalid or should be ignored. Implemented: rejected unless an extension is recognised.
Proposal: one sentence.

### F2. Core `shapes` vs `KHR_implicit_shapes` / `KHR_physics_rigid_bodies` — **Open**
S l.4066 says shapes serve "extension-defined physics colliders", but the published physics
extensions define their own shape array. It is unspecified whether a collider's
`geometry.shape` indexes the core `shapes` array in a 2.1 asset. Colliders have no TRS offset,
while bounding volumes do (world-model gap G7). Implemented (glTFWorldModel): both arrays
emitted with identical indices. Proposal: define the 2.1 relationship (ideally: extensions
reference core `shapes`).

## G. Accessors

### G1. Wider component types and animation inputs — **Open (question)**
float64/int64 are defined (S l.1351ff), but animation sampler input MUST be float32 (S l.3416).
float64 time series (simulation, sensor data) therefore cannot share a time axis with pose
animation. Proposal: consider float64 animation inputs under minVersion 2.1, or state the
rationale.

## H. Related extensions

### H1. KHR_audio_emitter could reuse `files` — **Open (for the audio extension authors)**
Audio clips carry their own `uri`/`bufferView`/`mimeType`. 2.1 `files` provides one mechanism
for this, with aliases. Proposal: allow `source.file` referencing `files` in 2.1 assets.
