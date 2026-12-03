// Regression coverage for bug #18 (task #21 — port of packages/parse-ts/
// test/overload-disambiguation.test.ts, the reference implementation this
// mirrors): disambiguateOverload (src/index.ts) skipped literal-ish args
// entirely, so an all-literal call to a fn name with multiple FIXED-type
// candidate rows fell through to candidates[0] unconditionally.
// math/transform is the sharpest case — it registered FOUR rows under one
// `m.transform` name (old order/mixed shapes; spec L1652-L1683 now defines
// exactly three vector-first rows (float2,float2x2), (float3,float3x3), (float4,float4x4) — see @gltfi/kernel's registry.ts ~line 283),
// and every corpus call site passes two array LITERALS, so the old code
// always mistyped the call as (float4x4,float3) regardless of the literals'
// actual lengths.
//
// NOTE (spec L1652-L1683): the FOUR-row history above is obsolete; math/transform
// now has exactly THREE vector-first rows (float2,float2x2), (float3,float3x3),
// (float4,float4x4), exercised below.
// Rather than hand-writing raw Lua source for each shape (this package's
// existing ptr-ctx.test.ts shows that's viable, but risks subtly-wrong
// syntax for a case this specific), these build a tiny IRModule with the
// m.transform op ALREADY correctly resolved, emit it to Lua (emitModuleLua
// always spells a vector/matrix const as a plain `{ ... }` table
// constructor — see emit.ts's constLiteral — reproducing the exact
// all-literal-args call shape the bug needs), then re-parse that Lua and
// assert parseModuleLua's own disambiguateOverload recovers the same
// overload. This is the same emit -> parse round-trip idiom this package's
// own handlers.test.ts uses.
import { describe, expect, it } from "vitest";
import { defaultValue, resolveOverload, type TypeSig } from "@gltfi/kernel";
import type { IRModule, IRType } from "@gltfi/ir";
import { emitModuleLua } from "@gltfi/emit-lua";
import { parseModuleLua } from "../src/index.js";

function moduleWithOp(op: string, inputTypes: Record<string, TypeSig>, argsData: Array<{ type: IRType; data: number[] }>, varType: IRType): IRModule {
  const overload = resolveOverload(op, inputTypes)!;
  return {
    variables: [{ name: "result", type: varType, initial: defaultValue(varType) }],
    events: [],
    stateSlots: [],
    procs: [],
    handlers: [
      {
        kind: "onStart",
        params: [{ name: "event", type: "ref" }],
        body: {
          k: "seq",
          stmts: [{ k: "setVar", varId: 0, expr: { k: "op", op, overload, args: argsData.map((a) => ({ k: "const" as const, type: a.type, data: a.data })) } }]
        }
      }
    ],
    meta: { nameMaps: { variables: ["result"], events: [], stateSlots: [], procs: [] }, sourceNodeIds: {} }
  };
}

const IDENTITY_4X4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 1];

describe("parseModuleLua - disambiguateOverload literal-shape filtering (#18/#21)", () => {
  // Spec L1652-L1683: math/transform has exactly THREE rows, vector first:
  // (float2,float2x2), (float3,float3x3), (float4,float4x4). An all-literal
  // call has no non-literal operand to probe, so the combined literal shapes
  // (2,4) / (3,9) / (4,16) must pick the row (float4 and float2x2 both have
  // four components, so no single arg is enough).
  const TRANSFORM_CASES: Array<{ a: IRType; aData: number[]; b: IRType; bData: number[] }> = [
    { a: "float2", aData: [1, 2], b: "float2x2", bData: [1, 0, 0, 1] },
    { a: "float3", aData: [1, 2, 3], b: "float3x3", bData: [1, 0, 0, 0, 1, 0, 0, 0, 1] },
    { a: "float4", aData: [1, 2, 3, 4], b: "float4x4", bData: IDENTITY_4X4 }
  ];
  for (const c of TRANSFORM_CASES) {
    it(`m.transform(${c.a}-literal, ${c.b}-literal) round-trips through the (${c.a},${c.b})->${c.a} row`, () => {
      const module = moduleWithOp(
        "math/transform",
        { a: c.a as TypeSig, b: c.b as TypeSig },
        [
          { type: c.a, data: c.aData },
          { type: c.b, data: c.bData }
        ],
        c.a
      );
      const { code } = emitModuleLua(module);
      expect(code).toContain("m.transform(");

      const { module: parsed, diagnostics } = parseModuleLua(code);
      expect(diagnostics.filter((d) => d.severity === "error"), code).toEqual([]);

      const stmt = parsed.handlers[0]?.body;
      const setVar = stmt && stmt.k === "seq" ? stmt.stmts[0] : undefined;
      expect(setVar?.k).toBe("setVar");
      const expr = setVar && setVar.k === "setVar" ? setVar.expr : undefined;
      if (expr?.k !== "op") throw new Error("expected op expr");

      expect(expr.overload.inputs).toEqual({ a: c.a, b: c.b });
      expect(expr.overload.outputs).toEqual({ value: c.a });
      expect(expr.args[0]).toMatchObject({ k: "const", type: c.a, data: c.aData });
      expect(expr.args[1]).toMatchObject({ k: "const", type: c.b, data: c.bData });
    });
  }

  // Spec L418 (floatN-only sqrt) / L1652-L1683 (vector-first transform): a
  // source call with types the spec does not define is a CLEAR compile error
  // naming the op, the argument types seen and the spec-defined overloads
  // (no per-element lowering).
  it("m.sqrt(float2x2 variable) is a clear compile error (sqrt is floatN-only, spec L418)", () => {
    const overload = { op: "math/sqrt", overloadIndex: 0, inputs: { a: "float2x2" }, outputs: { value: "float2x2" } } as unknown as ReturnType<typeof resolveOverload> & object;
    const module: IRModule = {
      variables: [
        { name: "x", type: "float2x2", initial: defaultValue("float2x2") },
        { name: "result", type: "float2x2", initial: defaultValue("float2x2") }
      ],
      events: [],
      stateSlots: [],
      procs: [],
      handlers: [
        {
          kind: "onStart",
          params: [{ name: "event", type: "ref" }],
          body: { k: "seq", stmts: [{ k: "setVar", varId: 1, expr: { k: "op", op: "math/sqrt", overload, args: [{ k: "varGet", varId: 0 }] } }] }
        }
      ],
      meta: { nameMaps: { variables: ["x", "result"], events: [], stateSlots: [], procs: [] }, sourceNodeIds: {} }
    };
    const { code } = emitModuleLua(module);
    const { diagnostics } = parseModuleLua(code);
    const errors = diagnostics.filter((d) => d.severity === "error");
    expect(errors.length, code).toBeGreaterThan(0);
    expect(errors[0].message).toContain("math/sqrt");
    expect(errors[0].message).toContain("float2x2");
    expect(errors[0].message).toContain("the spec defines");
    expect(errors[0].message).toContain("floatN");
  });

  // Removed non-spec overloads (spec L803 mix, L923-L952 isNaN/isInf scalar,
  // L1652-L1683 vector-first transform, L1684 slerp float2/float3 only, L418
  // length is floatN): each is a clear compile error naming the op, the
  // argument types seen and the spec-defined overloads.
  it.each([
    ["math/transform", ["float4x4", "float3"], "float3", "(a: float2, b: float2x2) -> value: float2; (a: float3, b: float3x3)"],
    ["math/transform", ["float3", "float4x4"], "float3", "(a: float2, b: float2x2)"],
    ["math/mix", ["float3", "float3", "float"], "float3", "c: F"],
    ["math/length", ["float2x2"], "float", "floatN"],
    ["math/isNaN", ["float3"], "bool", "(a: float) -> value: bool"],
    ["math/slerp", ["float4", "float4", "float"], "float4", "float2"]
  ] as const)("%s with argument types %j is a clear compile error", (op, argTypes, resultType, expectedOverloads) => {
    const overload = { op, overloadIndex: 0, inputs: {}, outputs: { value: resultType } } as unknown as ReturnType<typeof resolveOverload> & object;
    const module: IRModule = {
      variables: [
        ...argTypes.map((t, i) => ({ name: `x${i}`, type: t as IRType, initial: defaultValue(t as IRType) })),
        { name: "result", type: resultType as IRType, initial: defaultValue(resultType as IRType) }
      ],
      events: [],
      stateSlots: [],
      procs: [],
      handlers: [
        {
          kind: "onStart",
          params: [{ name: "event", type: "ref" }],
          body: {
            k: "seq",
            stmts: [{ k: "setVar", varId: argTypes.length, expr: { k: "op", op, overload, args: argTypes.map((_, i) => ({ k: "varGet" as const, varId: i })) } }]
          }
        }
      ],
      meta: { nameMaps: { variables: [...argTypes.map((_, i) => `x${i}`), "result"], events: [], stateSlots: [], procs: [] }, sourceNodeIds: {} }
    };
    const { code } = emitModuleLua(module);
    const { diagnostics } = parseModuleLua(code);
    const errors = diagnostics.filter((d) => d.severity === "error");
    expect(errors.length, code).toBeGreaterThan(0);
    expect(errors[0].message).toContain(op);
    expect(errors[0].message).toContain(argTypes.join(", "));
    expect(errors[0].message).toContain("the spec defines");
    expect(errors[0].message).toContain(expectedOverloads);
  });

  // lt/le/gt/ge's float-vs-int collision is NOT resolved by literal shape
  // (both rows are scalar, component count 1 either way) — this pins down
  // that the fix is a pure narrowing addition, not a behavior change, for
  // that pre-existing two-row case.
  it("m.lt(1, 2.5) (all-literal) still resolves to the float row, unchanged by this fix", () => {
    const module = moduleWithOp(
      "math/lt",
      { a: "float", b: "float" },
      [
        { type: "float", data: [1] },
        { type: "float", data: [2.5] }
      ],
      "bool"
    );
    const { code } = emitModuleLua(module);

    const { module: parsed, diagnostics } = parseModuleLua(code);
    expect(diagnostics.filter((d) => d.severity === "error"), code).toEqual([]);

    const stmt = parsed.handlers[0]?.body;
    const setVar = stmt && stmt.k === "seq" ? stmt.stmts[0] : undefined;
    const expr = setVar && setVar.k === "setVar" ? setVar.expr : undefined;
    if (expr?.k !== "op") throw new Error("expected op expr");

    expect(expr.overload.inputs).toEqual({ a: "float", b: "float" });
  });
});
