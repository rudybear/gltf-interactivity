#!/usr/bin/env node
// Copies the glTF Object Model pointer table of packages/kernel/src/
// object-model-table.ts (built to packages/kernel/dist) into the Lua, Python,
// C# and GDScript runtimes, between `BEGIN GENERATED OM TABLE` /
// `END GENERATED OM TABLE` marker lines. Rows are "shape|type|access" strings
// (`#` stands for every `{}` / `[]` template segment).
//
//   node scripts/gen-om-table.mjs            rewrite the generated blocks
//   node scripts/gen-om-table.mjs --check    exit 1 when a block is stale
//
// Needs `pnpm build` first (reads the compiled kernel).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { OBJECT_MODEL_TABLE } from "../packages/kernel/dist/object-model-table.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const check = process.argv.includes("--check");
const rows = OBJECT_MODEL_TABLE.map((e) => `${e.shape}|${e.type}|${e.access}`);
const q = (s) => JSON.stringify(s);

const TARGETS = [
  {
    file: "packages/runtime-lua/src/lua/pointer.lua",
    comment: "--",
    body: () => ["local OM_TABLE_ROWS = {", ...rows.map((r) => `  ${q(r)},`), "}"]
  },
  {
    file: "packages/runtime-py/src/py/gltfi_runtime/pointer.py",
    comment: "#",
    body: () => ["OM_TABLE_ROWS = [", ...rows.map((r) => `    ${q(r)},`), "]"]
  },
  {
    file: "packages/runtime-cs/src/cs/Pointer.cs",
    comment: "//",
    body: () => ["    static readonly string[] OmTableRows = new string[] {", ...rows.map((r) => `        ${q(r)},`), "    };"]
  },
  {
    file: "packages/runtime-gd/src/gd/pointer.gd",
    comment: "#",
    body: () => ["const OM_TABLE_ROWS: Array = [", ...rows.map((r) => `\t${q(r)},`), "]"]
  }
];

let stale = 0;
for (const t of TARGETS) {
  const full = path.join(ROOT, t.file);
  const src = fs.readFileSync(full, "utf8");
  const begin = new RegExp(`^[ \\t]*${t.comment.replace(/[/]/g, "\\/")} BEGIN GENERATED OM TABLE.*$`, "m");
  const end = new RegExp(`^[ \\t]*${t.comment.replace(/[/]/g, "\\/")} END GENERATED OM TABLE.*$`, "m");
  const b = begin.exec(src);
  const e = end.exec(src);
  if (!b || !e || e.index < b.index) {
    console.error(`MISSING markers in ${t.file}`);
    stale += 1;
    continue;
  }
  const next = src.slice(0, b.index + b[0].length) + "\n" + t.body().join("\n") + "\n" + src.slice(e.index);
  if (next !== src) {
    if (check) {
      console.error(`STALE ${t.file}`);
      stale += 1;
    } else {
      fs.writeFileSync(full, next);
      console.log(`updated ${t.file}`);
    }
  }
}
if (stale) process.exit(1);
console.log(check ? `object model table up to date (${rows.length} rows).` : `done (${rows.length} rows).`);
