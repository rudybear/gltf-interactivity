// ObjectModel.adoc deviations found by the gltf-cts suite, run through the real
// compiled C# runtime (src/cs/Pointer.cs) via Harness.cs: `*.length` of absent
// arrays, static-matrix nodes, escaped template parameter ids. Skipped when no
// dotnet is available (same policy as harness.test.ts).
import { execFileSync, spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ensureHarnessBuilt, HARNESS_DLL_PATH } from "../src/index.js";

type Resp = Record<string, unknown>;

function findDotnetBin(): string | null {
  const fromEnv = process.env.GLTFI_DOTNET;
  const candidates = [fromEnv, "dotnet", path.join(os.homedir(), ".dotnet", "dotnet"), "/usr/local/share/dotnet/dotnet", "/usr/lib/dotnet/dotnet"].filter(
    (x): x is string => Boolean(x)
  );
  for (const candidate of candidates) {
    try {
      execFileSync(candidate, ["--version"], { stdio: ["ignore", "ignore", "ignore"] });
      return candidate;
    } catch {
      // try next
    }
  }
  return null;
}

class AsyncHarness {
  private readonly child: ChildProcessWithoutNullStreams;
  private buf = "";
  private readonly pending: Array<(line: string) => void> = [];

  constructor(dotnetBin: string) {
    this.child = spawn(dotnetBin, [HARNESS_DLL_PATH]);
    this.child.stdout.setEncoding("utf8");
    this.child.stdout.on("data", (chunk: string) => {
      this.buf += chunk;
      let idx: number;
      // eslint-disable-next-line no-cond-assign
      while ((idx = this.buf.indexOf("\n")) !== -1) {
        const line = this.buf.slice(0, idx);
        this.buf = this.buf.slice(idx + 1);
        this.pending.shift()?.(line);
      }
    });
  }

  request(req: Record<string, unknown>): Promise<Resp> {
    return new Promise((resolve, reject) => {
      this.pending.push((line) => {
        let resp: Resp;
        try {
          resp = JSON.parse(line) as Resp;
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)));
          return;
        }
        if (!resp.ok) {
          reject(new Error(typeof resp.traceback === "string" ? `${String(resp.error)}\n${resp.traceback}` : String(resp.error)));
          return;
        }
        resolve(resp);
      });
      this.child.stdin.write(`${JSON.stringify(req)}\n`);
    });
  }

  dispose(): void {
    this.child.kill();
  }
}

function encNum(x: number): number | string {
  if (Number.isNaN(x)) return "NaN";
  if (x === Infinity) return "Infinity";
  if (x === -Infinity) return "-Infinity";
  return x;
}

function decNum(x: unknown): number {
  if (x === "NaN") return NaN;
  if (x === "Infinity") return Infinity;
  if (x === "-Infinity") return -Infinity;
  return Number(x);
}

function encAny(x: unknown): unknown {
  if (typeof x === "number") return encNum(x);
  if (Array.isArray(x)) return x.map(encAny);
  return x;
}

const dotnetBin = findDotnetBin();

const SOURCE = [
  "using System.Collections.Generic;",
  "using GltfiRuntime;",
  "namespace GltfiCompiled;",
  "public static class Module",
  "{",
  "    public static void Build(Engine rt)",
  "    {",
  "        for (int i = 0; i < 14; i++) rt.DeclareVar(\"float\", -1.0);",
  "        void Out(int i, double x) { rt.SetVarFloat(i, x); }",
  "        double B(bool b) => b ? 1.0 : 0.0;",
  "        void OnStart0()",
  "        {",
  "            foreach (var (slot, p) in new[] { (0, \"/skins.length\"), (1, \"/animations.length\"), (2, \"/nodes/1/children.length\") })",
  "            {",
  "                var r = rt.PtrGet(p, \"int\");",
  "                Out(slot, r.IsValid ? (double)r.Value! : -5.0);",
  "            }",
  "            var t = rt.PtrGet(\"/nodes/0/translation\", \"float3\");",
  "            Out(3, t.IsValid ? ((double[])t.Value!)[0] : -5.0);",
  "            Out(4, B(rt.PtrGet(\"/nodes/0/rotation\", \"float4\").IsValid));",
  "            Out(5, B(rt.PtrGet(\"/nodes/0/scale\", \"float3\").IsValid));",
  "            Out(6, B(rt.PtrSet(\"/nodes/0/translation\", \"float3\", new double[] { 7.0, 8.0, 9.0 })));",
  "            Out(7, B(rt.PtrSet(\"/nodes/0/rotation\", \"float4\", new double[] { 0.0, 0.0, 0.0, 1.0 })));",
  "            var back = rt.PtrGet(\"/nodes/0/translation\", \"float3\");",
  "            Out(8, back.IsValid ? ((double[])back.Value!)[0] : -5.0);",
  "            var a = rt.PtrGet(\"/nodes/[my~1index]/translation\", \"float3\", new Dictionary<string, object> { [\"my/index\"] = 1.0 });",
  "            Out(9, a.IsValid ? ((double[])a.Value!)[2] : -5.0);",
  "            var b = rt.PtrGet(\"/nodes/[a~0b]/translation\", \"float3\", new Dictionary<string, object> { [\"a~b\"] = 1.0 });",
  "            Out(10, b.IsValid ? ((double[])b.Value!)[2] : -5.0);",
  "            var m = rt.PtrGet(\"/nodes.length\", \"int\");",
  "            Out(11, m.IsValid ? (double)m.Value! : -5.0);",
  "            Out(12, B(rt.PtrGet(\"/nodes/9/children.length\", \"int\").IsValid));",
  "        }",
  "        rt.OnStart(OnStart0);",
  "    }",
  "}",
  ""
].join("\n");

describe.runIf(dotnetBin !== null)("GltfiRuntime.Pointer ObjectModel.adoc deviations", () => {
  let harness: AsyncHarness;
  beforeAll(() => {
    ensureHarnessBuilt(dotnetBin!);
    harness = new AsyncHarness(dotnetBin!);
  });
  afterAll(() => harness.dispose());

  it("absent array lengths, matrix-only nodes and escaped template parameter ids", async () => {
    const gltf = { nodes: [{ matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 3, 4, 5, 1] }, { translation: [1, 2, 3] }] };
    await harness.request({ cmd: "load", source: SOURCE, gltf, bin_b64: null });
    await harness.request({ cmd: "start" });
    const v: number[] = [];
    for (let i = 0; i < 13; i += 1) {
      const resp = await harness.request({ cmd: "get_var", i });
      v.push(Number((resp.data as unknown[])[0]));
    }
    expect(v.slice(0, 3)).toEqual([0, 0, 0]); // skins.length, animations.length, children.length: valid zero
    expect(v[3]).toBe(3); // matrix-only translation.x
    expect([v[4], v[5]]).toEqual([0, 0]); // rotation / scale undefined
    expect([v[6], v[7]]).toEqual([1, 0]); // translation writable, rotation refused
    expect(v[8]).toBe(7); // translation read back after the write
    expect([v[9], v[10]]).toEqual([3, 3]); // escaped template ids
    expect(v[11]).toBe(2); // nodes.length present
    expect(v[12]).toBe(0); // children.length of a missing node is invalid
  });
});
