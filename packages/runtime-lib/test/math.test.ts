import { describe, expect, it } from "vitest";
import { m } from "../src/math.js";

describe("m.* int32 wrap semantics", () => {
  it("addInt wraps at INT_MAX", () => {
    expect(m.addInt(2147483647, 1)).toBe(-2147483648);
  });
  it("subInt wraps at INT_MIN", () => {
    expect(m.subInt(-2147483648, 1)).toBe(2147483647);
  });
  it("mulInt wraps on overflow", () => {
    expect(m.mulInt(2147483647, 2)).toBe(-2);
  });
  it("absInt wraps INT_MIN (whose magnitude has no positive int32 representation)", () => {
    expect(m.absInt(-2147483648)).toBe(-2147483648);
  });
});

describe("m.* div/rem by zero", () => {
  it("divInt(x, 0) is 0 for nonzero x", () => {
    expect(m.divInt(7, 0)).toBe(0);
  });
  it("divInt(0, 0) is 0", () => {
    expect(m.divInt(0, 0)).toBe(0);
  });
  it("remInt(x, 0) is 0", () => {
    expect(m.remInt(7, 0)).toBe(0);
  });
  it("float div by zero still propagates Infinity/NaN (no int wrap involved)", () => {
    expect(m.div(1, 0)).toBe(Infinity);
    expect(m.div(-1, 0)).toBe(-Infinity);
    expect(Number.isNaN(m.div(0, 0) as number)).toBe(true);
  });
});

describe("m.ctz / m.popcnt edge cases", () => {
  it("ctz(0) is 32 (not the native clz32(0)=32 coincidence — verifying the explicit spec-mandated edge case)", () => {
    expect(m.ctz(0)).toBe(32);
  });
  it("ctz of a power of two is its bit index", () => {
    expect(m.ctz(8)).toBe(3);
  });
  it("popcnt counts over the unsigned 32-bit pattern (negative int32 has high bits set)", () => {
    // -1 as int32 is 0xFFFFFFFF: 32 set bits.
    expect(m.popcnt(-1)).toBe(32);
    expect(m.popcnt(0)).toBe(0);
    expect(m.popcnt(1)).toBe(1);
  });
});

describe("m.eq / m.eqInt / m.eqBool NaN and component-wise semantics", () => {
  it("eq is false for NaN compared to itself (component-wise, no implicit NaN-equality)", () => {
    expect(m.eq(Number.NaN, Number.NaN)).toBe(false);
  });
  it("eq is true for identical floats", () => {
    expect(m.eq(1.5, 1.5)).toBe(true);
  });
  it("eq on vectors is a per-component AND", () => {
    expect(m.eq([1, 2, 3], [1, 2, 3])).toBe(true);
    expect(m.eq([1, 2, 3], [1, 2, 4])).toBe(false);
  });
  it("eqInt / eqBool compare scalars directly", () => {
    expect(m.eqInt(5, 5)).toBe(true);
    expect(m.eqInt(5, 6)).toBe(false);
    expect(m.eqBool(true, true)).toBe(true);
    expect(m.eqBool(true, false)).toBe(false);
  });
});

describe("m.* NaN propagation through component-wise F ops", () => {
  it("add propagates NaN", () => {
    expect(Number.isNaN(m.add(Number.NaN, 1) as number)).toBe(true);
  });
  it("isNaN/isInf are scalar-float only (spec L923-L952)", () => {
    expect(m.isNaN(Number.NaN)).toBe(true);
    expect(m.isNaN(1)).toBe(false);
    expect(m.isInf(-Infinity)).toBe(true);
    expect(m.isInf(1)).toBe(false);
  });
});

describe("m.select / m.switchCase", () => {
  it("select picks a or b by the boolean condition", () => {
    expect(m.select(true, "a", "b")).toBe("a");
    expect(m.select(false, "a", "b")).toBe("b");
  });
  it("switchCase returns the matching case's value, else the default", () => {
    expect(m.switchCase(2, [1, 2, 3], ["one", "two", "three"], "none")).toBe("two");
    expect(m.switchCase(9, [1, 2, 3], ["one", "two", "three"], "none")).toBe("none");
  });
});

describe("m.normalize / m.inverse multi-output shape", () => {
  it("normalize returns {value, isValid}; zero-length vector is invalid", () => {
    const ok = m.normalize([3, 4]);
    expect(ok.isValid).toBe(true);
    expect(ok.value[0]).toBeCloseTo(0.6);
    expect(ok.value[1]).toBeCloseTo(0.8);
    const zero = m.normalize([0, 0]);
    expect(zero.isValid).toBe(false);
  });
  it("inverse reports isValid=false for a singular matrix", () => {
    const singular = m.inverse([0, 0, 0, 0]);
    expect(singular.isValid).toBe(false);
  });
});

describe("type conversions", () => {
  it("floatToInt truncates toward zero and wraps NaN/Infinity to 0", () => {
    expect(m.floatToInt(3.7)).toBe(3);
    expect(m.floatToInt(-3.7)).toBe(-3);
    expect(m.floatToInt(Number.NaN)).toBe(0);
    expect(m.floatToInt(Infinity)).toBe(0);
  });
  it("floatToBool is false iff NaN or zero", () => {
    expect(m.floatToBool(0)).toBe(false);
    expect(m.floatToBool(Number.NaN)).toBe(false);
    expect(m.floatToBool(2.5)).toBe(true);
    expect(m.floatToBool(-2.5)).toBe(true);
  });
});

describe("spec-exact math ops (L803, L1485-L1547, L1652-L1748, L1884)", () => {
  it("mix is component-wise with c of the same type (spec L803)", () => {
    expect(m.mix([0, 10], [10, 20], [0.5, 0])).toEqual([5, 10]);
    expect(m.mix(0, 10, 0.25)).toBe(2.5);
    expect(Number.isNaN(m.mix([0, 1], [1, 2], [Number.NaN, 0])[0])).toBe(true);
  });
  it("length/normalize/dot accept scalar float", () => {
    expect(m.length(-3)).toBe(3);
    expect(m.dot(2, 3)).toBe(6);
    expect(m.normalize(-4)).toEqual({ value: -1, isValid: true });
    expect(m.normalize(0)).toEqual({ value: 0, isValid: false });
    expect(m.normalize([Infinity, 1]).isValid).toBe(false);
    expect(m.normalize([Number.NaN, 1]).isValid).toBe(false);
  });
  it("transform: a = vector, b = same-dimension matrix, no implicit w", () => {
    // column-major 2x2 rotation by 90 degrees: columns (0,1) and (-1,0)
    expect(m.transform([1, 0], [0, 1, -1, 0])).toEqual([0, 1]);
    const id3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    expect(m.transform([1, 2, 3], id3)).toEqual([1, 2, 3]);
    const trans4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 6, 7, 1];
    expect(m.transform([1, 1, 1, 0], trans4)).toEqual([1, 1, 1, 0]);
    expect(m.transform([1, 1, 1, 1], trans4)).toEqual([6, 7, 8, 1]);
  });
  it("matDecompose returns translation/rotation/scale only", () => {
    const out = m.matDecompose([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 2, 3, 1]);
    expect(Object.keys(out).sort()).toEqual(["rotation", "scale", "translation"]);
    expect(out.translation).toEqual([1, 2, 3]);
  });
  it("slerp float3: antiparallel yields a unit-length perpendicular sweep, near-parallel lerps", () => {
    const mid = m.slerp([1, 0, 0], [-1, 0, 0], 0.5);
    expect(Math.hypot(...mid)).toBeCloseTo(1);
    expect(mid[0]).toBeCloseTo(0);
    expect(m.slerp([1, 0, 0], [1, 0, 0], 0.5)).toEqual([1, 0, 0]);
    expect(m.slerp([0, 0, 0], [2, 0, 0], 0.5)).toEqual([1, 0, 0]);
    const q = m.slerp([1, 0, 0], [0, 1, 0], 0.5);
    expect(q[0]).toBeCloseTo(Math.SQRT1_2);
    expect(q[1]).toBeCloseTo(Math.SQRT1_2);
  });
  it("slerp float2 uses the signed angle (spec L1688-L1717)", () => {
    const q = m.slerp([1, 0], [0, -1], 0.5);
    expect(q[0]).toBeCloseTo(Math.SQRT1_2);
    expect(q[1]).toBeCloseTo(-Math.SQRT1_2);
  });
});

describe("m.clamp (spec L759-L782: min(max(a, min(b, c)), max(b, c)))", () => {
  it("handles unordered bounds (b > c)", () => {
    expect(m.clamp(0, 3, 1)).toBe(1);
    expect(m.clamp(2, 3, 1)).toBe(2);
    expect(m.clamp(5, 3, 1)).toBe(3);
    expect(m.clampInt(-7, 3, 1)).toBe(1);
    expect(m.clampInt(2, 3, 1)).toBe(2);
    expect(m.clampInt(9, 3, 1)).toBe(3);
  });
  it("propagates NaN from every position", () => {
    for (const args of [[NaN, 1, 3], [2, NaN, 3], [2, 1, NaN], [NaN, 3, 1], [2, 3, NaN]] as const) {
      expect(Number.isNaN(m.clamp(...args) as number)).toBe(true);
    }
  });
  it("orders signed zeros (-0 < +0)", () => {
    expect(Object.is(m.clamp(0, -0, -0), -0)).toBe(true);
    expect(Object.is(m.clamp(-0, 0, 0), 0)).toBe(true);
  });
  it("is component-wise on vectors", () => {
    expect(m.clamp([5, 0, 2], [3, 3, 1], [1, 1, 3])).toEqual([3, 1, 2]);
  });
});

describe("m.inverse (spec L1779-L1799)", () => {
  const zeros = (n: number) => new Array(n).fill(0);
  const allPositiveZero = (v: number[]) => v.every((x) => Object.is(x, 0));
  it("returns +0 matrices and isValid=false for singular matrices", () => {
    for (const mat of [[1, 2, 2, 4], [1, 2, 3, 2, 4, 6, 7, 8, 9], [1, 2, 3, 4, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]]) {
      const r = m.inverse(mat);
      expect(r.isValid).toBe(false);
      expect(r.value).toEqual(zeros(mat.length));
      expect(allPositiveZero(r.value)).toBe(true);
    }
  });
  it("returns +0 matrices and isValid=false for NaN / infinite matrices", () => {
    for (const mat of [[1, NaN, 0, 1], [1, 0, 0, 0, 1, 0, 0, 0, NaN], [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, NaN], [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, Infinity, 0, 0, 1]]) {
      const r = m.inverse(mat);
      expect(r.isValid).toBe(false);
      expect(allPositiveZero(r.value)).toBe(true);
    }
  });
  it("inverts regular matrices", () => {
    expect(m.inverse([2, 0, 0, 4])).toMatchObject({ isValid: true, value: [0.5, -0, -0, 0.25] });
  });
});
