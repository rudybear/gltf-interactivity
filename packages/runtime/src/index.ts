export * from "./interpreter.js";
export * from "./host.js";
export * from "./event-bus.js";
export {
  assertValidExtension,
  assertValidGraph,
  decodeDataUri,
  resolveEmbeddedBuffers,
  resolveGltfBuffers,
  type ActiveCameraProjection,
  type ResolveBuffersOptions
} from "@gltfi/kernel";
// Extension Object Model templates (draft / vendor extensions): the rows a
// host passes as `objectModelExtensions`, re-exported so hosts need one import.
export { ObjectModelRegistry, createObjectModelRegistry, registerObjectModelTemplates, unregisterObjectModelTemplates } from "@gltfi/kernel";
export type { ObjectModelExtensions, OmExtensionRow, OmType, OmAccess } from "@gltfi/kernel";
