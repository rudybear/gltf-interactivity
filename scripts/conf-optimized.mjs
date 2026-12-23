#!/usr/bin/env node
// Conformance of OPTIMIZED graphs (docs/design/graph-optimizer.md): every asset
// of the Khronos corpus and of the glTF 2.1 suite goes through
// @gltfi/optimize, and the resulting corpus through every conformance runner:
// interpreter (both graph modes), the five compiled engines, the five round
// trips. The same oracles as for the original assets. Needs `pnpm build`.
//
// Checked per asset before that: the input is not modified, a second run gives
// the same bytes, optimizing the result again changes nothing, the result is
// valid, imports without diagnostics, and decompiles in all five languages to
// the script of the original (up to names that contain a node number).
//
// --allow-missing: skip runners whose toolchain is not installed (CI: godot).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ROOT, runConformanceRunners } from "./conf-runners.mjs";

const load = (pkg) => import(path.join(ROOT, "packages", pkg, "dist/index.js"));
const { loadTestAssets } = await import(path.join(ROOT, "packages/conformance/dist/assets.js"));
const { optimizeGraph } = await load("optimize");
const { importGraph } = await load("ir");
const { validateGraph } = await load("verify");
const { parseContainer, spliceGraph, writeContainer } = await load("gltf");
const emitters = {
  ts: (await load("emit-ts")).emitModule,
  lua: (await load("emit-lua")).emitModuleLua,
  py: (await load("emit-py")).emitModulePy,
  cs: (await load("emit-cs")).emitModuleCs,
  gd: (await load("emit-gd")).emitModuleGd
};

const CORPORA = [
  ["Khronos corpus", path.join(ROOT, "external/glTF-Test-Assets-Interactivity/Tests/Interactivity")],
  ["glTF 2.1 suite", path.join(ROOT, "conformance/gltf21/Tests/Interactivity")]
];
const allowMissing = process.argv.includes("--allow-missing");
const withoutNumbers = (code) => code.replace(/\d+/g, "#");
let failed = 0;

for (const [label, root] of CORPORA) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "gltfi-optimized-"));
  try {
    const assets = loadTestAssets(root);
    let changed = 0;
    let removed = 0;
    const refused = [];
    const index = [];
    for (const asset of assets) {
      const problem = (text) => {
        failed += 1;
        console.error(`FAIL ${asset.name}: ${text}`);
      };
      const container = parseContainer(new Uint8Array(fs.readFileSync(asset.glbPath)));
      const ext = container.json.extensions.KHR_interactivity;
      const graphIndex = ext.graph ?? 0;
      const graph = ext.graphs[graphIndex];
      const text = JSON.stringify(graph);
      const result = optimizeGraph(graph);
      if (JSON.stringify(graph) !== text) problem("the input graph was modified");
      let glb = writeContainer(container);
      if (result.refused) {
        const codes = [...new Set(result.diagnostics.map((d) => d.code))];
        refused.push(`${asset.name} (${codes.join(", ")})`);
        if (codes[0] !== "GO002") problem(`refused with ${codes.join(", ")}`);
      } else if (result.changed) {
        changed += 1;
        removed += graph.nodes.length - result.graph.nodes.length;
        const optimized = JSON.stringify(result.graph);
        if (JSON.stringify(optimizeGraph(JSON.parse(text)).graph) !== optimized) problem("not deterministic");
        if (optimizeGraph(result.graph).changed) problem("not idempotent");
        if (!validateGraph(result.graph).ok) problem("the optimized graph is invalid");
        const before = importGraph(graph);
        const after = importGraph(result.graph);
        if (after.diagnostics.length > before.diagnostics.length) problem(`new import diagnostics: ${after.diagnostics.map((d) => d.code).join(", ")}`);
        for (const [lang, emit] of Object.entries(emitters)) {
          if (withoutNumbers(emit(before.module).code) !== withoutNumbers(emit(after.module).code)) problem(`decompiles to a different ${lang} script`);
        }
        glb = writeContainer(spliceGraph(container, graphIndex, result.graph).container);
      }
      const base = path.basename(asset.name);
      const dir = path.join(out, asset.name);
      fs.mkdirSync(path.join(dir, "glTF-Binary"), { recursive: true });
      fs.mkdirSync(path.join(dir, "test-Json"), { recursive: true });
      fs.writeFileSync(path.join(dir, "glTF-Binary", `${base}.glb`), glb);
      fs.copyFileSync(asset.testPath, path.join(dir, "test-Json", `${base}.json`));
      index.push({ name: asset.name, variants: { "glTF-Binary": `${base}.glb`, "test-Json": `${base}.json` } });
    }
    fs.writeFileSync(path.join(out, "test-index.json"), JSON.stringify(index));
    fs.writeFileSync(path.join(out, "mathtests-index.json"), "[]");
    console.log(`${label}: ${assets.length} assets, ${changed} changed (${removed} nodes removed), ${refused.length} left alone because import approximates them`);
    for (const line of refused) console.log(`  not optimized: ${line}`);
    if (changed === 0) {
      failed += 1;
      console.error(`FAIL ${label}: no asset was changed, the gate checks nothing`);
    }
    failed += runConformanceRunners(out, { allowMissing });
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
}
if (failed) {
  console.error(`${failed} check(s) failed.`);
  process.exit(1);
}
console.log("Optimized graphs: all runners passed.");
