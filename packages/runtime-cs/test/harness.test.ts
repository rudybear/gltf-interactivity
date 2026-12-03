// Parity spot-checks for the compiled C# KHR_interactivity runtime
// (src/cs/*.cs) driven through the actual Harness.cs protocol (see that
// file's own header, and packages/conformance/src/run-compiled-cs.ts's for
// why the real runner needs a synchronous FIFO bridge to this same process
// — these tests have no such constraint, since vitest tests are happily
// async, so a plain async spawn + stdout "data" listener suffices here,
// exactly mirroring @gltfi/runtime-py's identical test file). These are NOT
// full conformance runs (that's conf:cs's job), just fast, targeted checks
// on the numeric-semantics corners the task called out (int32 wrap incl.
// INT_MIN/-1 edges, float/int division and remainder by zero, ctz/popcnt,
// the math/random LCG sequence, NaN comparisons) plus one small end-to-end
// engine smoke test exercising rt.DeclareVar/OnStart/PtrSet/PtrGet against
// a tiny synthetic glTF document, loaded exactly the way the conformance
// runner loads emit-cs's output (a full module source string, not a file).
//
// `dotnet` may legitimately be absent from a given CI/dev environment (this
// task explicitly does not add it there) — every test in this file checks
// for it up front and calls `ctx.skip()` with a console warning instead of
// failing when it's unavailable, same policy this task's own report
// documents for the M.cs parity/e2e vitest coverage.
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

describe.runIf(dotnetBin !== null)("GltfiRuntime.M numeric-semantics parity (via Harness.cs's eval_m)", () => {
  let harness: AsyncHarness;

  beforeAll(() => {
    ensureHarnessBuilt(dotnetBin!);
    harness = new AsyncHarness(dotnetBin!);
  });

  afterAll(() => {
    harness.dispose();
  });

  async function evalM(fn: string, args: unknown[]): Promise<number | boolean | string> {
    const resp = await harness.request({ cmd: "eval_m", fn, args: args.map(encAny) });
    const result = resp.result;
    return typeof result === "string" && (result === "NaN" || result === "Infinity" || result === "-Infinity")
      ? decNum(result)
      : (result as number | boolean | string);
  }

  it("wraps int32 arithmetic the same way ECMAScript's `x | 0` does, including INT_MIN edges", async () => {
    expect(await evalM("AddInt", [2147483647, 1])).toBe(-2147483648);
    expect(await evalM("SubInt", [-2147483648, 1])).toBe(2147483647);
    expect(await evalM("NegInt", [-2147483648])).toBe(-2147483648);
    expect(await evalM("MulInt", [65536, 65536])).toBe(0);
  });

  it("returns +-Infinity/NaN for float division/remainder by zero (C# int division/remainder THROW instead)", async () => {
    expect(await evalM("Div", [1.0, 0.0])).toBe(Infinity);
    expect(await evalM("Div", [-1.0, 0.0])).toBe(-Infinity);
    expect(await evalM("Div", [0.0, 0.0])).toBeNaN();
    expect(await evalM("DivInt", [5, 0])).toBe(0);
    expect(await evalM("Rem", [5.0, 0.0])).toBeNaN();
    expect(await evalM("RemInt", [5, 0])).toBe(0);
  });

  it("matches JS's masked/sign-extending shift semantics (lsl/asr) — native C# `<<`/`>>` on `int` already do this", async () => {
    expect(await evalM("Lsl", [20, 32])).toBe(20);
    expect(await evalM("Lsl", [20, 33])).toBe(40);
    expect(await evalM("Asr", [-7, 1])).toBe(-4);
    expect(await evalM("Asr", [-8, 1])).toBe(-4);
  });

  it("matches ctz(0)=32 and unsigned popcnt exactly (via System.Numerics.BitOperations)", async () => {
    expect(await evalM("Ctz", [0])).toBe(32);
    expect(await evalM("Ctz", [8])).toBe(3);
    expect(await evalM("Clz", [1])).toBe(31);
    expect(await evalM("Popcnt", [-1])).toBe(32);
    expect(await evalM("Popcnt", [7])).toBe(3);
  });

  it("propagates NaN through comparisons the same way JS does (NaN never equals anything, including itself)", async () => {
    expect(await evalM("Eq", [NaN, NaN])).toBe(false);
    expect(await evalM("IsNaN", [NaN])).toBe(true);
    expect(await evalM("Eq", [[NaN, 1.0], [NaN, 1.0]])).toBe(false);
    // Min/Max must be order-independent NaN-propagating (native C#
    // Math.Min/Math.Max already are — unlike Python's min()/max() builtins,
    // which needed a hand-written fmin/fmax fix in that backend).
    expect(await evalM("Min", [1, NaN])).toBeNaN();
    expect(await evalM("Min", [NaN, 1])).toBeNaN();
    expect(await evalM("Max", [1, NaN])).toBeNaN();
  });

  it("math/transform is (vector, matrix) column-major, dimension-matched (spec L1652-L1683)", async () => {
    // float2 x float2x2: out[row] = sum_col mat[col*2+row]*vec[col]
    expect(await evalM("Transform", [[1, 2], [1, 2, 3, 4]])).toEqual([7, 10]);
    expect(await evalM("Transform", [[1, 2, 3], [1, 0, 0, 0, 2, 0, 0, 0, 3]])).toEqual([1, 4, 9]);
    // float4 x float4x4: no implicit w; translation column only affects w-scaled terms.
    const m4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 6, 7, 1];
    expect(await evalM("Transform", [[1, 1, 1, 0], m4])).toEqual([1, 1, 1, 0]);
    expect(await evalM("Transform", [[1, 1, 1, 1], m4])).toEqual([6, 7, 8, 1]);
  });

  it("math/mix is component-wise with a same-typed c (spec L803) and NaN propagates", async () => {
    expect(await evalM("Mix", [[0, 10], [10, 20], [0.5, 0.0]])).toEqual([5, 10]);
    expect(await evalM("Mix", [0, 10, 0.25])).toBe(2.5);
    expect(await evalM("Mix", [NaN, 1, 0.5])).toBeNaN();
  });

  it("math/length, normalize, dot accept scalar float (spec L1485-L1570)", async () => {
    expect(await evalM("Length", [-3])).toBe(3);
    expect(await evalM("Dot", [-3, 2])).toBe(-6);
    expect(await evalM("Length", [[3, 4]])).toBe(5);
  });

  it("math/slerp float2/float3 follows spec L1684-L1748", async () => {
    const r2 = (await evalM("Slerp", [[1, 0], [0, 1], 0.5])) as unknown as number[];
    expect(r2[0]).toBeCloseTo(Math.SQRT1_2, 9);
    expect(r2[1]).toBeCloseTo(Math.SQRT1_2, 9);
    const r3 = (await evalM("Slerp", [[2, 0, 0], [0, 4, 0], 0.5])) as unknown as number[];
    expect(r3[0]).toBeCloseTo(3 * Math.SQRT1_2, 9);
    expect(r3[1]).toBeCloseTo(3 * Math.SQRT1_2, 9);
    expect(r3[2]).toBeCloseTo(0, 9);
  });

  it("draws the exact same LCG sequence as the TS oracle's default seed", async () => {
    const source = [
      "using GltfiRuntime;",
      "namespace GltfiCompiled;",
      "public static class Module",
      "{",
      "    public sealed class Vars",
      "    {",
      "        private readonly Engine E;",
      "        public Vars(Engine e) { E = e; }",
      "        public double v0 { get => E.GetVarFloat(0); set => E.SetVarFloat(0, value); }",
      "        public double v1 { get => E.GetVarFloat(1); set => E.SetVarFloat(1, value); }",
      "        public double v2 { get => E.GetVarFloat(2); set => E.SetVarFloat(2, value); }",
      "        public double v3 { get => E.GetVarFloat(3); set => E.SetVarFloat(3, value); }",
      "        public double v4 { get => E.GetVarFloat(4); set => E.SetVarFloat(4, value); }",
      "    }",
      "    public static void Build(Engine rt)",
      "    {",
      "        for (int i = 0; i < 5; i++) rt.DeclareVar(\"float\", 0.0);",
      "        var V = new Vars(rt);",
      "        void OnStart0()",
      "        {",
      "            V.v0 = rt.Random();",
      "            V.v1 = rt.Random();",
      "            V.v2 = rt.Random();",
      "            V.v3 = rt.Random();",
      "            V.v4 = rt.Random();",
      "        }",
      "        rt.OnStart(OnStart0);",
      "    }",
      "}",
      ""
    ].join("\n");
    await harness.request({ cmd: "load", source, gltf: null, bin_b64: null });
    await harness.request({ cmd: "start" });
    const draws: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      const resp = await harness.request({ cmd: "get_var", i });
      draws.push(decNum((resp.data as unknown[])[0]));
    }

    let jsState = 123456789;
    const jsSeq: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      jsState = (1664525 * jsState + 1013904223) >>> 0;
      jsSeq.push(jsState / 0xffffffff);
    }
    expect(draws).toEqual(jsSeq);
  });
});

describe.runIf(dotnetBin !== null)("GltfiRuntime.Engine end-to-end smoke test", () => {
  let harness: AsyncHarness;

  beforeAll(() => {
    ensureHarnessBuilt(dotnetBin!);
    harness = new AsyncHarness(dotnetBin!);
  });

  afterAll(() => {
    harness.dispose();
  });

  it("runs a hand-written module source against a synthetic glTF document (DeclareVar/OnStart/SetVarFloat/PtrSet/PtrGet)", async () => {
    const source = [
      "using System.Collections.Generic;",
      "using GltfiRuntime;",
      "namespace GltfiCompiled;",
      "public static class Module",
      "{",
      "    public sealed class Vars",
      "    {",
      "        private readonly Engine E;",
      "        public Vars(Engine e) { E = e; }",
      "        public double v0 { get => E.GetVarFloat(0); set => E.SetVarFloat(0, value); }",
      "        public double v1 { get => E.GetVarFloat(1); set => E.SetVarFloat(1, value); }",
      "        public double v2 { get => E.GetVarFloat(2); set => E.SetVarFloat(2, value); }",
      "        public double v3 { get => E.GetVarFloat(3); set => E.SetVarFloat(3, value); }",
      "    }",
      "    public static void Build(Engine rt)",
      "    {",
      "        for (int i = 0; i < 4; i++) rt.DeclareVar(\"float\", 0.0);",
      "        var V = new Vars(rt);",
      "        void OnStart0()",
      "        {",
      "            V.v0 = 42.0;",
      "            var args = new Dictionary<string, object> { [\"nodeIndex\"] = 0.0 };",
      "            rt.PtrSet(\"/nodes/[nodeIndex]/translation\", \"float3\", new double[] { 1.0, 2.0, 3.0 }, args);",
      "            var result = rt.PtrGet(\"/nodes/[nodeIndex]/translation\", \"float3\", args);",
      "            var value = (double[])result.Value;",
      "            V.v1 = value[0];",
      "            V.v2 = value[1];",
      "            V.v3 = value[2];",
      "        }",
      "        rt.OnStart(OnStart0);",
      "    }",
      "}",
      ""
    ].join("\n");
    const gltf = { nodes: [{ translation: [0, 0, 0] }] };
    await harness.request({ cmd: "load", source, gltf, bin_b64: null });
    await harness.request({ cmd: "start" });
    const v0 = await harness.request({ cmd: "get_var", i: 0 });
    expect((v0.data as unknown[])[0]).toBe(42);

    const v1 = await harness.request({ cmd: "get_var", i: 1 });
    const v2 = await harness.request({ cmd: "get_var", i: 2 });
    const v3 = await harness.request({ cmd: "get_var", i: 3 });
    expect([(v1.data as unknown[])[0], (v2.data as unknown[])[0], (v3.data as unknown[])[0]]).toEqual([1, 2, 3]);
  });
});

describe.runIf(dotnetBin !== null)("objectModelExtensions (instance-scoped extension Object Model templates)", () => {
  let harness: AsyncHarness;
  beforeAll(() => {
    ensureHarnessBuilt(dotnetBin!);
    harness = new AsyncHarness(dotnetBin!);
  });
  afterAll(() => harness.dispose());

  const source = [
    "using System.Collections.Generic;",
    "using GltfiRuntime;",
    "namespace GltfiCompiled;",
    "public static class Module",
    "{",
    "    public static void Build(Engine rt)",
    "    {",
    "        for (int i = 0; i < 6; i++) rt.DeclareVar(\"float\", 0.0);",
    "        void B(int slot, bool b) { rt.SetVarFloat(slot, b ? 1.0 : 0.0); }",
    "        void OnStart0()",
    "        {",
    "            B(0, rt.PtrSet(\"/extensions/KHR_audio_emitter/sources/0/playing\", \"bool\", true));",
    "            B(1, rt.PtrSet(\"/extensions/KHR_audio_emitter/emitters/0/gain\", \"float\", 0.25));",
    "            B(2, rt.PtrSet(\"/extensions/KHR_audio_emitter/emitters/0/gain\", \"float3\", new double[] { 0, 0, 0 }));",
    "            B(3, rt.PtrSet(\"/extensions/KHR_audio_emitter/emitters.length\", \"int\", 4.0));",
    "            B(4, rt.PtrSet(\"/extensions/KHR_audio_emitter/sources/0/unknown\", \"bool\", true));",
    "            B(5, rt.PtrGet(\"/extensions/KHR_audio_emitter/emitters/0/gain\", \"float\").IsValid);",
    "        }",
    "        rt.OnStart(OnStart0);",
    "    }",
    "}",
    ""
  ].join("\n");
  const gltf = { extensions: { KHR_audio_emitter: { emitters: [{ gain: 1 }], sources: [{}] } } };
  const rows = [
    { template: "/extensions/KHR_audio_emitter/sources/{}/playing", type: "bool", access: "rw", extension: "KHR_audio_emitter" },
    { template: "/extensions/KHR_audio_emitter/emitters/{}/gain", type: "float", access: "rw", extension: "KHR_audio_emitter" },
    { template: "/extensions/KHR_audio_emitter/emitters.length", type: "int", access: "ro", extension: "KHR_audio_emitter" }
  ];
  async function vars(object_model_extensions?: unknown): Promise<number[]> {
    await harness.request({ cmd: "load", source, gltf, bin_b64: null, object_model_extensions });
    await harness.request({ cmd: "start" });
    const out: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      out.push(((await harness.request({ cmd: "get_var", i })).data as unknown[])[0] as number);
    }
    return out;
  }

  it("registered pointers set/get, type-check and honour read-only; unregistered stay invalid; no leak across engines", async () => {
    expect(await vars(rows)).toEqual([1, 1, 0, 0, 0, 1]);
    // Loading again without rows builds a fresh Engine that must not see them.
    expect(await vars()).toEqual([0, 0, 0, 0, 0, 0]);
  });
});

describe.runIf(dotnetBin !== null)("select bubbling + event/stopPropagation (spec L4504-L4547)", () => {
  let harness: AsyncHarness;
  beforeAll(() => {
    ensureHarnessBuilt(dotnetBin!);
    harness = new AsyncHarness(dotnetBin!);
  });
  afterAll(() => harness.dispose());

  // Nodes: 0 -> 1 -> 2 (2 is the deepest). Handlers append a digit to v0
  // (v0 = v0*10 + k) so v0 records the exact dispatch order.
  const source = (h1Stop: string): string =>
    [
      "using GltfiRuntime;",
      "namespace GltfiCompiled;",
      "public static class Module",
      "{",
      "    public static void Build(Engine rt)",
      "    {",
      "        rt.DeclareVar(\"float\", 0.0);",
      "        void H(int k) { rt.SetVarFloat(0, rt.GetVarFloat(0) * 10 + k); }",
      "        rt.OnSelect(2, false, p => { H(1); " + h1Stop + " });",
      "        rt.OnSelect(2, false, p => { H(2); });",
      "        rt.OnSelect(1, false, p => { H(3); });",
      "        rt.OnSelect(0, false, p => { H(4); });",
      "    }",
      "}",
      ""
    ].join("\n");
  const gltf = { nodes: [{ children: [1] }, { children: [2] }, {}] };

  async function run(h1Stop: string): Promise<number> {
    await harness.request({ cmd: "load", source: source(h1Stop), gltf, bin_b64: null });
    await harness.request({ cmd: "start" });
    await harness.request({ cmd: "fire_select", node: 2 });
    const resp = await harness.request({ cmd: "get_var", i: 0 });
    return decNum((resp.data as unknown[])[0]);
  }

  it("without stopPropagation every ancestor level runs deepest-first", async () => {
    expect(await run("")).toBe(1234);
  });
  it("stopImmediate=false stops ancestor levels but finishes this level's handlers", async () => {
    expect(await run('rt.StopPropagation("event:onSelect", false);')).toBe(12);
  });
  it("stopImmediate=true also skips this level's remaining handlers", async () => {
    expect(await run('rt.StopPropagation("event:onSelect", true);')).toBe(1);
  });
});

describe("dotnet availability", () => {
  it("notes whether `dotnet` was found (skips the suites above cleanly otherwise)", () => {
    if (dotnetBin === null) {
      // eslint-disable-next-line no-console
      console.warn("gltfi runtime-cs tests: no `dotnet` executable found on PATH (or $GLTFI_DOTNET) -- skipping C# harness tests.");
    }
    expect(true).toBe(true);
  });
});
