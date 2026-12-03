// Runs test_object_model_extensions.py (Engine object_model_extensions).
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PYTHON_SRC_DIR } from "../src/index.js";

const here = path.dirname(fileURLToPath(import.meta.url));

describe("gltfi_runtime object model extensions (python unittest)", () => {
  it("passes test_object_model_extensions.py", () => {
    const r = spawnSync(process.env.GLTFI_PYTHON ?? "python3", ["-m", "unittest", "test_object_model_extensions", "-v"], {
      cwd: here,
      env: { ...process.env, PYTHONPATH: PYTHON_SRC_DIR }
    });
    expect(`${r.stdout}${r.stderr}`).toContain("OK");
    expect(r.status).toBe(0);
  });
});
