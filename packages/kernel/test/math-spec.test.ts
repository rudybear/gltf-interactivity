// Spec-literal quaternion/matrix math (Specification.adoc @895b1e2): no implicit
// normalization, NaN propagation, degenerate-input rules.
import { describe, expect, it } from "vitest";
import { mat2Invert, mat3Invert, mat4Invert, quatAngleBetween, quatFromAxisAngle, quatFromDirections, quatSlerp, quatToAxisAngle } from "../src/math.js";

const SQH = Math.SQRT1_2;

describe("quat math is spec-literal", () => {
  it("quatFromAxisAngle does not normalize the axis (L2039)", () => {
    const q = quatFromAxisAngle([2, 0, 0], Math.PI);
    expect(q[0]).toBeCloseTo(2);
    expect(q[3]).toBeCloseTo(0);
    expect(quatFromAxisAngle([1, Number.NaN, 0], 1)[1]).toBeNaN();
  });
  it("quatToAxisAngle: |w| close to one gives angle 0 and an axis-aligned axis (L2074)", () => {
    for (const w of [1, -1]) {
      const r = quatToAxisAngle([0, 0, 0, w]);
      expect(r.angle).toBe(0);
      expect(r.axis).toEqual([1, 0, 0]);
    }
    expect(quatToAxisAngle([0, 0, 0, Number.NaN]).angle).toBeNaN();
    const r = quatToAxisAngle([0, 0, SQH, SQH]);
    expect(r.angle).toBeCloseTo(Math.PI / 2);
    expect(r.axis[2]).toBeCloseTo(1);
  });
  it("quatFromDirections: parallel, antiparallel, NaN (L2114)", () => {
    expect(quatFromDirections([1, 0, 0], [1, 0, 0])).toEqual([0, 0, 0, 1]);
    for (const a of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [SQH, SQH, 0]]) {
      const q = quatFromDirections(a, a.map((x) => -x));
      expect(q[3]).toBe(0);
      expect(Math.hypot(q[0], q[1], q[2])).toBeCloseTo(1);
      expect(q[0] * a[0] + q[1] * a[1] + q[2] * a[2]).toBeCloseTo(0);
    }
    expect(quatFromDirections([1, Number.NaN, 0], [0, 1, 0]).every(Number.isNaN)).toBe(true);
    const q = quatFromDirections([1, 0, 0], [0, 1, 0]);
    expect(q[2]).toBeCloseTo(SQH);
    expect(q[3]).toBeCloseTo(SQH);
  });
  it("quatAngleBetween is 2*acos(dot) with no abs (L2002)", () => {
    expect(quatAngleBetween([0, 0, 0, 1], [0, 0, 0, -1])).toBeCloseTo(2 * Math.PI);
    expect(quatAngleBetween([0, 0, 0, 1], [0, 0, 0, Number.NaN])).toBeNaN();
  });
  it("quatSlerp: antiparallel is a no-op, NaN propagates (L2226)", () => {
    expect(quatSlerp([0, 0, 0, 1], [0, 0, 0, -1], 0.5)).toEqual([0, 0, 0, 1]);
    expect(quatSlerp([0, 0, 0, Number.NaN], [0, 0, 0, 1], 0.5).every(Number.isNaN)).toBe(true);
  });
});

describe("matrix inverse of a non-invertible matrix (L1779)", () => {
  it("is all positive zeros with isValid false", () => {
    for (const [fn, n] of [[mat2Invert, 4], [mat3Invert, 9], [mat4Invert, 16]] as const) {
      const singular = fn(new Array(n).fill(0));
      expect(singular.isValid).toBe(false);
      expect(singular.value.every((x) => Object.is(x, 0))).toBe(true);
      const nan = fn(new Array(n).fill(Number.NaN));
      expect(nan.isValid).toBe(false);
      expect(nan.value.every((x) => Object.is(x, 0))).toBe(true);
    }
  });
});
