// Spec edge cases pinned by the generated glTF conformance suite
// (scripts/gen-gltf21-conformance.mjs): math/clamp with unordered bounds / NaN /
// signed zeros, math/inverse of singular and NaN matrices, degenerate inputs of
// the other math ops, and omitted default flow sockets (`for.completed`, ...).
// Runs every checked-in GLB through the interpreter here; `pnpm conf:gltf21`
// runs the very same graphs on the compiled TS/Lua/Python/C#/GDScript runtimes.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createRuntimeFromGlbFile } from "@gltfi/runtime/node";
import { CONFORMANCE_ACTIVE_CAMERA, interpEngineFromRuntime, judgeTest, type TestJson } from "../src/index.js";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const SUITE = path.join(ROOT, "conformance/gltf21/Tests/Interactivity/gltf21");

describe.each(["math_clamp_edges", "math_inverse_edges", "math_degenerate_inputs", "flow_default_socket"])("gltf21/%s (interpreter)", (name) => {
  it("passes every sub-test", () => {
    const testJson = JSON.parse(fs.readFileSync(path.join(SUITE, name, "test-Json", `${name}.json`), "utf8")) as TestJson;
    expect(testJson.tests[0].subTests.length).toBeGreaterThan(10);
    const result = judgeTest(
      () => interpEngineFromRuntime(createRuntimeFromGlbFile(path.join(SUITE, name, "glTF-Binary", `${name}.glb`), { activeCamera: CONFORMANCE_ACTIVE_CAMERA })),
      testJson
    );
    expect(result.failures).toEqual([]);
    expect(result.ok).toBe(true);
  });
});
