// Runs every conformance runner (interpreter in both graph modes, compiled
// engines, round trips) on one corpus root, for conf-gltf21.mjs and
// conf-optimized.mjs. Runners whose toolchain is missing (dotnet, godot,
// python3) are reported as SKIPPED; that fails unless `allowMissing`.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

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

/** Returns the number of runners that failed. */
export function runConformanceRunners(corpusRoot, { allowMissing = false } = {}) {
  const env = { ...process.env, GLTFI_CONFORMANCE_ROOT: corpusRoot };
  for (const dir of [path.join(os.homedir(), ".dotnet"), path.join(os.homedir(), ".local/bin")]) {
    if (fs.existsSync(dir)) env.PATH = `${dir}${path.delimiter}${env.PATH}`;
  }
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
    const r = spawnSync("node", [path.join(ROOT, "packages/conformance/dist", `${script}.js`), ...args], { env, encoding: "utf8", maxBuffer: 1 << 28 });
    const lines = `${r.stdout}${r.stderr}`.trim().split("\n");
    const ok = r.status === 0;
    console.log(`${ok ? "PASS" : "FAIL"} ${label}: ${lines.filter((l) => /\d+ tests/.test(l)).pop() ?? lines.pop()}`);
    if (!ok) {
      failed += 1;
      console.log(lines.join("\n"));
    }
  }
  return failed;
}
