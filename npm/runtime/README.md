# @gltfi/runtime

Reference interpreter for glTF [`KHR_interactivity`](https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Khronos/KHR_interactivity) behavior graphs, plus a small host wrapper for scene viewers. Zero dependencies, ESM, ES2020 syntax, no side effects (tree-shakable), no DOM / Node APIs in the main entry. Ships as a single unminified file (`dist/index.js`, the workspace `@gltfi/kernel` is inlined) so older bundlers that only read `main` can consume it directly.

## Usage (browser)

```ts
import { InteractivityRuntime, resolveGraph, type SceneAdapter } from "@gltfi/runtime";

// gltf: parsed glTF JSON; glbBin: optional GLB BIN chunk (needed for animation sampling)
const graph = resolveGraph(gltf); // honors extensions.KHR_interactivity.graph (default 0)
const runtime = new InteractivityRuntime(graph, gltf, glbBin);

// .gltf with `data:` URIs or external .bin files: resolve every buffer first
// (GLB BIN chunk, data URIs, and external files through your own loader).
import { resolveGltfBuffers } from "@gltfi/runtime";
const buffers = await resolveGltfBuffers(gltf, { glbBin, loadExternal: async (uri) => new Uint8Array(await (await fetch(new URL(uri, assetUrl))).arrayBuffer()) });
const runtime2 = new InteractivityRuntime(graph, gltf, glbBin, { buffers });

const adapter: SceneAdapter = {
  // Called for every pointer/set (and interpolation step), e.g. "/nodes/3/translation".
  applyPointer(pointer, value) { /* mirror the write into your scene */ }
};
runtime.bindAdapter(adapter);
runtime.start(); // fires event/onStart

function frame(dtSeconds: number) {
  runtime.tick(dtSeconds); // timers, delays, interpolations, animations, onTick
  if (runtime.consumeDirty()) { /* scene state changed: re-render */ }
}

// Input (KHR_node_selectability / KHR_node_hoverability): node index, hit point,
// and for selection optionally the ray origin.
runtime.setHover(nodeIndex, [x, y, z]);
runtime.setHover(-1, [NaN, NaN, NaN]); // pointer is over nothing: fires hover-out
runtime.setSelection(nodeIndex, [x, y, z], [ox, oy, oz]);
```

### Static graph mode

By default the graph is live: the interpreter looks at it afresh, so an in-place edit is followed. If your host does not edit graphs while they run (a viewer or a player), say so and the per-tick scan of all nodes goes away:

```ts
const runtime = new InteractivityRuntime(graph, gltf, glbBin, { staticGraph: true }); // also a createRuntime option
```

The behaviour is the same as long as the promise is kept. If you do edit the graph object, call `runtime.notifyGraphChanged()` between ticks (with the bare core: `notifyGraphChanged(runtimeGraph)`): the graph is validated and read again and everything derived from it is rebuilt; variables, delays and node state are kept. The call works in the default mode too. Details: [static-graph-mode.md](https://github.com/rudybear/gltf-interactivity/blob/main/docs/design/static-graph-mode.md).

### Invalid graphs

Inputs are validated against the spec's Validation section at load. `resolveGraph`, `createRuntime` and `new InteractivityRuntime(...)` throw an `InteractivityValidationError` if the extension or graph is invalid (an invalid default graph rejects the whole extension, so no graph runs):

```ts
import { InteractivityValidationError, resolveGraph, InteractivityRuntime } from "@gltfi/runtime";

try {
  const runtime = new InteractivityRuntime(resolveGraph(gltf), gltf, glbBin);
} catch (e) {
  if (e instanceof InteractivityValidationError) {
    for (const d of e.diagnostics) console.warn(d.code, d.message, d.section, d.path); // e.scope: "graph" | "extension"
  } else throw e;
}
```

`e.message` is only a one-line summary (error count plus the first error); to display reasons, use `e.diagnostics` (each has `code`, `message`, `path`, `nodeIndex`) rather than parsing `message`.

To run an unvalidated, in-progress graph anyway, pass `{ validate: false }` (4th constructor argument / `createRuntime` option). `validateExtension(ext)` and `validateGraphObject(graph)` return the diagnostics without throwing.

The runtime never mutates the glTF JSON or graph you pass in (it works on its own deep copy), and a graph must omit empty `types` / `variables` / `events` / `declarations` / `nodes` arrays (the spec forbids `[]`).

Other exports: `createRuntime`, `executeFlow`, `advanceTime` (the bare interpreter core), `compareValues`, `evaluateGraphTests` (Khronos test-asset protocol), `normalizeGraph`, and all public types (`Graph`, `RuntimeGraph`, `Value`, `ValueType`, `TestJson`, ...).

## glTF 2.1 Object Model pointers

`pointer/get|set|interpolate` also resolve
the glTF 2.1 core pointers: `/nodes/{}/visible`, `/materials/{}/emissiveStrength`,
`/nodes/{}/boundingVolume/{translation,rotation,scale}`, `/shapes/{}/<type>/<param>`, the
read-only `/shapes.length`, `/files.length`, `/externalAssets.length` and the ref pointers
`/shapes/{}`, `/files/{}`, `/externalAssets/{}`, `/externalAssets/{}/file`, `/nodes/{}/externalAsset`.
Only `visible` and `emissiveStrength` are gated on `asset.minVersion >= 2.1` (below it: `isValid` false / `err`); the structural pointers resolve whenever the JSON exists. `applyPointer` receives the resolved
pointer (e.g. `/nodes/3/visible`, a boolean); an animation channel targeting `visible` produces
the same call. A node with both the core flag and `KHR_node_visibility` is visible only if both
are true (`effectiveNodeVisible` in `@gltfi/kernel`). The `asset/majorVersion|minorVersion`
virtual pointers report 2.1 only for such assets, else 2.0.

## glTF 2.1 container helpers: `@gltfi/runtime/gltf`

Browser-safe, zero-dependency (no `node:` imports) glTF 2.1 helpers, bundled from the
workspace's `@gltfi/gltf` modules: `parseContainer` / `writeContainer` (GLB v2 and v3, byte
preserving), `getBufferBytes`, `getChunkBytes`, `bufferChunkIndex`, `GLB_CHUNK_ENCODING_PLAIN`,
version helpers (`isValidVersion`, `tryParseVersion`, `parseVersion`, `compareVersions`,
`minVersionAtLeast`), `downlevelTo20`, `convertGlbV3ToV2`, `findQuantizedAttributes`,
`findSparseIndexedAttributes`, `validateGltf21`, `resolveJsonPointer`, plus the JSON-splicing
helpers (`locateJsonSpan`, `applyEdits`, `spliceGraph`, `extensionsNeededByGraph`) and types.

```js
import { parseContainer, minVersionAtLeast, downlevelTo20 } from "@gltfi/runtime/gltf";
const c = parseContainer(new Uint8Array(await (await fetch("a.glb")).arrayBuffer()));
if (minVersionAtLeast(c.json, "2.1")) downlevelTo20(c.json);
```

## Node helpers: `@gltfi/runtime/node`

```ts
import { createInteractivityRuntimeFromGlbFile } from "@gltfi/runtime/node";

const runtime = createInteractivityRuntimeFromGlbFile("scene.glb");
```

Re-exports everything from the main entry (the same single copy, so `instanceof` works across both) and adds `node:fs`-based GLB loading (`createRuntimeFromGlbFile`, `createInteractivityRuntimeFromGlbFile`, `evaluateTest`, `debugRun`). Browser code should import only the package root, which never touches `node:fs`.

## Several assets in one session (inter-GLB events)

Custom events whose `id` does not start with `_` are public. Join several runtimes to one `EventBus` and they are forwarded between assets:

```js
import { EventBus, InteractivityRuntime } from "@gltfi/runtime";

const bus = new EventBus();
const a = new InteractivityRuntime(graphA, gltfA);
const b = new InteractivityRuntime(graphB, gltfB);
a.joinEventBus(bus, "A");
b.joinEventBus(bus, "B"); // join everything before calling start()
a.start();
b.start();
```

An `event/send` in one runtime also triggers the `event/receive` nodes of every other joined runtime that declares the same event `id` with compatible value sockets (the receiver's sockets must exist in the sender with the same types). Delivery is synchronous in the same tick, after the sender's own receivers, in join order; events sent from inside a delivery are queued and delivered after it returns. `ref` values are forwarded verbatim, so a ref echoed back compares equal under `ref/eq`; a ref is not re-targeted to the receiving asset. `_`-prefixed and id-less events never leave their graph. The KHR_interactivity spec leaves all of this application-specific; these rules follow the corpus's `InterGlb/README.md`. `joinEventBus` returns a function that leaves the bus; without a bus nothing changes.

## License

MIT
