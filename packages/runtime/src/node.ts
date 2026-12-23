// Node-only shim around the environment-neutral interpreter core: reads GLB
// files from disk (JSON + BIN chunk splitting) and wires the result into
// createRuntime. Import this from Node/CLI code (conformance runner, debug
// tooling); browser bundlers should stick to the package root, which never
// touches node:fs.
import fs from "node:fs";
import type { ActiveCamera } from "@gltfi/kernel";
import {
  createRuntime,
  evaluateGraphTests,
  executeFlow,
  resolveGraph,
  type RuntimeGraph,
  type TestEntry,
  type TestJson,
  type TestResult
} from "./interpreter.js";
import { InteractivityRuntime } from "./host.js";

export * from "./interpreter.js";
export * from "./host.js";

function readGlb(filePath: string): { json: any; bin: Buffer | null } {
  const data = fs.readFileSync(filePath);
  const magic = data.toString("utf8", 0, 4);
  if (magic !== "glTF") {
    throw new Error(`Invalid GLB magic in ${filePath}`);
  }
  let offset = 12;
  let jsonChunk: Buffer | null = null;
  let binChunk: Buffer | null = null;
  while (offset < data.length) {
    const chunkLength = data.readUInt32LE(offset);
    const chunkType = data.readUInt32LE(offset + 4);
    offset += 8;
    const chunkData = data.subarray(offset, offset + chunkLength);
    offset += chunkLength;
    if (chunkType === 0x4e4f534a) {
      jsonChunk = chunkData;
    } else if (chunkType === 0x004e4942) {
      binChunk = chunkData;
    }
  }
  if (!jsonChunk) {
    throw new Error(`Missing JSON chunk in ${filePath}`);
  }
  return { json: JSON.parse(jsonChunk.toString("utf8")), bin: binChunk };
}

export function createRuntimeFromGlbFile(glbPath: string, options: { activeCamera?: ActiveCamera | null; staticGraph?: boolean } = {}): RuntimeGraph {
  const { json: gltf, bin } = readGlb(glbPath);
  const graph = resolveGraph(gltf);
  return createRuntime(graph, gltf, { binary: bin ?? undefined, activeCamera: options.activeCamera, staticGraph: options.staticGraph });
}

// F10: the InteractivityRuntime (host.ts) sibling of createRuntimeFromGlbFile
// above — builds the higher-level host wrapper (hover/select bubbling,
// dirty tracking) instead of a bare RuntimeGraph. Needed for
// UserInteractions-category conformance tests (@gltfi/conformance's
// judgeInteractionTest), which drive fireSelect/fireHoverIn/fireHoverOut —
// capabilities the bare RuntimeGraph + interp-adapter.ts's EngineLike don't
// have (see host.ts's asEngineLike() for the bridge to EngineInteractive).
export function createInteractivityRuntimeFromGlbFile(glbPath: string, options: { staticGraph?: boolean } = {}): InteractivityRuntime {
  const { json: gltf, bin } = readGlb(glbPath);
  const graph = resolveGraph(gltf);
  return new InteractivityRuntime(graph, gltf, bin ?? undefined, options);
}

// Follows the official protocol from glTF-Test-Assets-Interactivity. Thin
// file-loading wrapper around the core's evaluateGraphTests: builds a fresh
// runtime per sub-test (matching the corpus's isolated-test-case protocol)
// straight from the GLB on disk.
export function evaluateTest(entry: TestEntry): TestResult {
  const testJson = JSON.parse(fs.readFileSync(entry.testPath, "utf8")) as TestJson;
  return evaluateGraphTests(() => createRuntimeFromGlbFile(entry.glbPath), testJson);
}

export function debugRun(glbPath: string, nodeId: number) {
  const runtime = createRuntimeFromGlbFile(glbPath);
  runtime.trace = [];
  executeFlow(runtime, nodeId);
  return { variables: runtime.variables, trace: runtime.trace, gltf: runtime.gltf };
}
export * from "./event-bus.js";
