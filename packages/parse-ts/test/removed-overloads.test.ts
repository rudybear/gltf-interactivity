// Calls whose argument types the spec does not define (overloads that older
// registry revisions invented) must produce a CLEAR compile error naming the
// op, the argument types seen and the spec-defined overloads (derived from the
// kernel registry rows), never a silent re-typing of an argument.
import { describe, expect, it } from "vitest";
import { parseModule } from "../src/index.js";

function wrap(varDecl: string, stmt: string, extraVars = ""): string {
  return `
import { createEngine, m } from "@gltfi/runtime-lib";
export default createEngine((rt) => {
  const V = rt.vars({ result: ${varDecl}, f: rt.float(1), v3: rt.float3(1, 2, 3), v4: rt.float4(1, 2, 3, 4), m2: rt.float2x2(1, 0, 0, 1), m4: rt.float4x4(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)${extraVars} });
  const E = rt.events({});
  rt.onStart(() => {
    ${stmt}
  });
});
`;
}

function firstError(code: string): string {
  const errs = parseModule(code).diagnostics.filter((d) => d.severity === "error");
  expect(errs.length, code).toBeGreaterThan(0);
  return errs[0].message;
}

describe("removed overloads are reported, not silently re-typed", () => {
  it.each([
    ["m.sqrt(float2x2)", "rt.float2x2()", "V.result = m.sqrt(V.m2);", "math/sqrt", "float2x2"],
    ["m.isNaN(float3)", "rt.bool(false)", "V.result = m.isNaN(V.v3);", "math/isNaN", "float3"],
    ["m.length(float4x4)", "rt.float(0)", "V.result = m.length(V.m4);", "math/length", "float4x4"],
    ["m.mix(vec, vec, scalar)", "rt.float3(0, 0, 0)", "V.result = m.mix(V.v3, V.v3, V.f);", "math/mix", "float3, float3, float"],
    ["m.slerp(float4, float4, float)", "rt.float4(0, 0, 0, 0)", "V.result = m.slerp(V.v4, V.v4, V.f);", "math/slerp", "float4, float4, float"],
    ["m.transform(float3, float4x4)", "rt.float3(0, 0, 0)", "V.result = m.transform(V.v3, V.m4);", "math/transform", "float3, float4x4"],
    ["m.transform(matrix, vector)", "rt.float3(0, 0, 0)", "V.result = m.transform(V.m4, V.v3);", "math/transform", "float4x4, float3"]
  ])("%s", (_label, decl, stmt, op, seen) => {
    const msg = firstError(wrap(decl, stmt));
    expect(msg).toContain(op);
    expect(msg).toContain(`argument types (${seen})`);
    expect(msg).toContain("the spec defines:");
  });

  it("the diagnostic lists the spec-defined rows (math/transform)", () => {
    const msg = firstError(wrap("rt.float3(0, 0, 0)", "V.result = m.transform(V.m4, V.v3);"));
    expect(msg).toContain("(a: float2, b: float2x2) -> value: float2");
    expect(msg).toContain("(a: float3, b: float3x3) -> value: float3");
    expect(msg).toContain("(a: float4, b: float4x4) -> value: float4");
  });

  it("accepts the spec overloads", () => {
    const ok = [
      ["rt.float3(0, 0, 0)", "V.result = m.transform(V.v3, [1, 0, 0, 0, 1, 0, 0, 0, 1]);"],
      ["rt.float4(0, 0, 0, 0)", "V.result = m.transform(V.v4, V.m4);"],
      ["rt.float3(0, 0, 0)", "V.result = m.mix(V.v3, V.v3, V.v3);"],
      ["rt.float(0)", "V.result = m.sqrt(V.f);"],
      ["rt.float(0)", "V.result = m.length(V.f);"],
      ["rt.bool(false)", "V.result = m.isNaN(V.f);"],
      ["rt.float3(0, 0, 0)", "V.result = m.slerp(V.v3, V.v3, V.f);"]
    ];
    for (const [decl, stmt] of ok) {
      const errs = parseModule(wrap(decl, stmt)).diagnostics.filter((d) => d.severity === "error");
      expect(errs, stmt).toEqual([]);
    }
  });
});
