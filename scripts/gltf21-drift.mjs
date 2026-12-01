#!/usr/bin/env node
// Informational drift report: what changed on KhronosGroup/glTF's
// `draft-2.1` branch since the commit this repo's glTF 2.1 support was
// pinned to (docs/design/gltf-2.1.md). Not part of CI. Exits 0 even when
// `gh` is unavailable or the API call fails.
//
//   pnpm gltf21:drift [--pin <sha>]
import { execFileSync } from "node:child_process";

const DEFAULT_PIN = "895b1e2a5e0016ec371449a6ab320b0888a5af76";
const args = process.argv.slice(2);
const pinIdx = args.indexOf("--pin");
const pin = pinIdx >= 0 ? args[pinIdx + 1] : DEFAULT_PIN;
const SPEC_PREFIX = "specification/2.1/";

function gh(endpoint) {
  return JSON.parse(
    execFileSync("gh", ["api", endpoint], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 })
  );
}

try {
  // The compare endpoint pages both commits and files; walk pages until empty.
  const pages = [];
  for (let page = 1; page <= 10; page += 1) {
    const data = gh(`repos/KhronosGroup/glTF/compare/${pin}...draft-2.1?per_page=100&page=${page}`);
    if (page > 1 && !(data.commits?.length || data.files?.length)) break;
    pages.push(data);
    if ((data.commits?.length ?? 0) < 100 && (data.files?.length ?? 0) < 100) break;
  }
  const first = pages[0];
  const commits = [...new Map(pages.flatMap((p) => p.commits ?? []).map((c) => [c.sha, c])).values()];
  const files = [...new Map(pages.flatMap((p) => p.files ?? []).map((f) => [f.filename, f])).values()];
  console.log(`glTF draft-2.1 vs pinned ${pin.slice(0, 7)}: ${first.status}, ahead by ${first.ahead_by}, behind by ${first.behind_by}`);
  if (commits.length === 0) {
    console.log("No new commits on draft-2.1 since the pin.");
  } else {
    console.log(`\nNew commits (${commits.length}):`);
    for (const c of commits) {
      console.log(`  ${c.sha.slice(0, 7)}  ${c.commit.message.split("\n")[0]}`);
    }
    const spec = files.filter((f) => f.filename.startsWith(SPEC_PREFIX));
    console.log(`\nChanged files under ${SPEC_PREFIX} (${spec.length} of ${files.length} total):`);
    for (const f of spec) {
      console.log(`  ${f.status.padEnd(9)} +${f.additions}/-${f.deletions}  ${f.filename}`);
    }
    console.log(`\nReview, then update the pin in docs/design/gltf-2.1.md and scripts/gltf21-drift.mjs.`);
  }
} catch (e) {
  const reason = e && e.code === "ENOENT" ? "`gh` is not installed" : `gh api failed: ${String(e.stderr || e.message).trim().split("\n")[0]}`;
  console.log(`gltf21:drift skipped (${reason}).`);
}
process.exit(0);
