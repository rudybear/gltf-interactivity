export * from "./engine.js";
export * from "./math.js";
export * from "./value.js";
export { ptrGet, ptrSet } from "./pointer.js";
export { InteractivityValidationError, isInteractivityValidationError } from "@gltfi/kernel";
// Extension Object Model templates (draft / vendor extensions): the rows a
// host passes as `objectModelExtensions`, re-exported so hosts need one import.
export { ObjectModelRegistry, createObjectModelRegistry, registerObjectModelTemplates, unregisterObjectModelTemplates } from "@gltfi/kernel";
export type { ObjectModelExtensions, OmExtensionRow, OmType, OmAccess } from "@gltfi/kernel";
