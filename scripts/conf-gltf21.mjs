#!/usr/bin/env node
// Runs the glTF 2.1 interactivity conformance suite (conformance/gltf21, see
// scripts/gen-gltf21-conformance.mjs) on the interpreter, every compiled
// runtime and the round-trip pipelines. Needs `pnpm build` first. Runners
// whose toolchain is missing (dotnet, godot, python3) are reported as SKIPPED
// when --allow-missing is passed, otherwise they fail.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const allowMissing = process.argv.includes("--allow-missing");
const env = { ...process.env, GLTFI_CONFORMANCE_ROOT: path.join(ROOT, "conformance/gltf21/Tests/Interactivity") };
for (const dir of [path.join(os.homedir(), ".dotnet"), path.join(os.homedir(), ".local/bin")]) {
  if (fs.existsSync(dir)) env.PATH = `${dir}${path.delimiter}${env.PATH}`;
}
const RUNNERS = [
  ["interpreter", "run-interp", null],
  ["interpreter, static graph", "run-interp", null, "--static-graph"],
  ["compiled ts", "run-compiled", null],
  ["compiled lua", "run-compiled-lua", null],
  ["compiled py", "run-compiled-py", "python3"],
  ["compiled cs", "run-compiled-cs", "dotnet"],
  ["compiled gd", "run-compiled-gd", "godot"],
  ["roundtrip ts", "run-roundtrip", null],
  ["roundtrip lua", "run-roundtrip-lua", null],
  ["roundtrip py", "run-roundtrip-py", "python3"],
  ["roundtrip cs", "run-roundtrip-cs", "dotnet"],
  ["roundtrip gd", "run-roundtrip-gd", "godot"]
];
const have = (bin) => {
  const r = spawnSync(bin, ["--version"], { env, stdio: "ignore" });
  return !r.error;
};
let failed = 0;
for (const [label, script, tool, ...args] of RUNNERS) {
  if (tool && !have(tool)) {
    console.log(`SKIPPED ${label}: ${tool} not found`);
    if (!allowMissing) failed += 1;
    continue;
  }
  const r = spawnSync("node", [path.join(ROOT, "packages/conformance/dist", `${script}.js`), ...args], { env, encoding: "utf8" });
  const lines = `${r.stdout}${r.stderr}`.trim().split("\n");
  const ok = r.status === 0;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}: ${lines.filter((l) => /\d+ tests/.test(l)).pop() ?? lines.pop()}`);
  if (!ok) {
    failed += 1;
    console.log(lines.join("\n"));
  }
}
if (failed) {
  console.error(`${failed} runner(s) failed.`);
  process.exit(1);
}
console.log("glTF 2.1 conformance: all runners passed.");
