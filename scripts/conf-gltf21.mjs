#!/usr/bin/env node
// Runs the glTF 2.1 interactivity conformance suite (conformance/gltf21, see
// scripts/gen-gltf21-conformance.mjs) on the interpreter, every compiled
// runtime and the round-trip pipelines. Needs `pnpm build` first. Runners
// whose toolchain is missing (dotnet, godot, python3) are reported as SKIPPED
// when --allow-missing is passed, otherwise they fail.
import path from "node:path";
import { ROOT, runConformanceRunners } from "./conf-runners.mjs";

const failed = runConformanceRunners(path.join(ROOT, "conformance/gltf21/Tests/Interactivity"), { allowMissing: process.argv.includes("--allow-missing") });
if (failed) {
  console.error(`${failed} runner(s) failed.`);
  process.exit(1);
}
console.log("glTF 2.1 conformance: all runners passed.");
