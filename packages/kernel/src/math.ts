// Pure math helpers used by the KHR_interactivity op set: quaternion and
// matrix algebra, spherical interpolation, and easing. Environment-neutral,
// no dependency on the value model or runtime state.

export function quatNormalize(q: number[]): number[] {
  const len = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
}

export function quatMul(a: number[], b: number[]): number[] {
  const ax = a[0], ay = a[1], az = a[2], aw = a[3];
  const bx = b[0], by = b[1], bz = b[2], bw = b[3];
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz
  ];
}

// math/slerp for float2 and float3 only (spec L1684-L1748).
export function vectorSlerp(a: number[], b: number[], t: number): number[] {
  const EPS = 1e-6; // implementation-defined "close to" threshold
  const la = Math.hypot(...a);
  const lb = Math.hypot(...b);
  const lerp = (): number[] => a.map((item, index) => (1 - t) * item + t * (b[index] ?? 0));
  // Step 2 (spec L1696, L1727): zero-length fallback to plain lerp.
  if (la < EPS || lb < EPS) {
    return lerp();
  }
  const na = a.map((item) => item / la);
  const nb = b.map((item) => item / lb);
  const L = (1 - t) * la + t * lb;
  if (a.length === 2) {
    // float2 algorithm (spec L1688-L1717): signed angle, 2D rotation of a-hat.
    let theta = Math.acos(na[0] * nb[0] + na[1] * nb[1]);
    if (na[0] * nb[1] - na[1] * nb[0] < 0) {
      theta = -theta;
    }
    const c = Math.cos(t * theta);
    const s = Math.sin(t * theta);
    return [(na[0] * c - na[1] * s) * L, (na[0] * s + na[1] * c) * L];
  }
  // float3 algorithm (spec L1719-L1748).
  const d = na[0] * nb[0] + na[1] * nb[1] + na[2] * nb[2];
  if (d > 1 - EPS) {
    return lerp(); // step 5
  }
  let r: number[];
  if (d < -1 + EPS) {
    // step 6: any unit vector perpendicular to a-hat (cross with the least-aligned axis).
    const ax = Math.abs(na[0]);
    const ay = Math.abs(na[1]);
    const az = Math.abs(na[2]);
    const axis = ax <= ay && ax <= az ? [1, 0, 0] : ay <= az ? [0, 1, 0] : [0, 0, 1];
    r = [
      na[1] * axis[2] - na[2] * axis[1],
      na[2] * axis[0] - na[0] * axis[2],
      na[0] * axis[1] - na[1] * axis[0]
    ];
  } else {
    r = [
      na[1] * nb[2] - na[2] * nb[1],
      na[2] * nb[0] - na[0] * nb[2],
      na[0] * nb[1] - na[1] * nb[0]
    ];
  }
  const rl = Math.hypot(...r);
  r = r.map((item) => item / rl);
  // steps 8-10: rotate a-hat about r by c*acos(d) (Rodrigues == unit quaternion rotation), scale by L.
  const angle = t * Math.acos(Math.max(-1, Math.min(1, d)));
  const cs = Math.cos(angle);
  const sn = Math.sin(angle);
  const rxa = [r[1] * na[2] - r[2] * na[1], r[2] * na[0] - r[0] * na[2], r[0] * na[1] - r[1] * na[0]];
  const rda = r[0] * na[0] + r[1] * na[1] + r[2] * na[2];
  return na.map((item, i) => (item * cs + rxa[i] * sn + r[i] * rda * (1 - cs)) * L);
}

// Spec L2226-L2275: no normalization; d < 0 flips b; d close to one => linear
// weights; NaN/Inf propagate.
export function quatSlerp(a: number[], b: number[], t: number): number[] {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  let bx = b[0];
  let by = b[1];
  let bz = b[2];
  let bw = b[3];
  if (d < 0) {
    d = -d;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }
  let ka: number;
  let kb: number;
  if (d > 0.9995) {
    ka = 1 - t;
    kb = t;
  } else {
    const omega = Math.acos(d);
    const so = Math.sin(omega);
    ka = Math.sin(omega * (1 - t)) / so;
    kb = Math.sin(omega * t) / so;
  }
  return [a[0] * ka + bx * kb, a[1] * ka + by * kb, a[2] * ka + bz * kb, a[3] * ka + bw * kb];
}

export function mat4Identity(): number[] {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

// 2x2/3x3 matrices are column-major, matching the 4x4 convention.
export function mat2Mul(a: number[], b: number[]): number[] {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3]
  ];
}

export function mat2Determinant(m: number[]): number {
  return m[0] * m[3] - m[1] * m[2];
}

export function mat2Invert(m: number[]): { value: number[]; isValid: boolean } {
  const det = mat2Determinant(m);
  // Spec L1790-L1795: zero, NaN or infinite determinant => isValid false and an all-positive-zero matrix.
  if (!det || !Number.isFinite(det)) {
    return { value: [0, 0, 0, 0], isValid: false };
  }
  const inv = 1 / det;
  return { value: [m[3] * inv, -m[1] * inv, -m[2] * inv, m[0] * inv], isValid: true };
}

export function mat3Mul(a: number[], b: number[]): number[] {
  const out = new Array(9).fill(0);
  for (let i = 0; i < 3; i += 1) {
    for (let j = 0; j < 3; j += 1) {
      out[i + j * 3] =
        a[i] * b[j * 3] +
        a[i + 3] * b[j * 3 + 1] +
        a[i + 6] * b[j * 3 + 2];
    }
  }
  return out;
}

export function mat3Determinant(m: number[]): number {
  return (
    m[0] * (m[4] * m[8] - m[5] * m[7]) -
    m[3] * (m[1] * m[8] - m[2] * m[7]) +
    m[6] * (m[1] * m[5] - m[2] * m[4])
  );
}

export function mat3Invert(m: number[]): { value: number[]; isValid: boolean } {
  const det = mat3Determinant(m);
  if (!det || !Number.isFinite(det)) {
    return { value: new Array(9).fill(0), isValid: false };
  }
  const inv = 1 / det;
  return {
    value: [
      (m[4] * m[8] - m[5] * m[7]) * inv,
      (m[2] * m[7] - m[1] * m[8]) * inv,
      (m[1] * m[5] - m[2] * m[4]) * inv,
      (m[5] * m[6] - m[3] * m[8]) * inv,
      (m[0] * m[8] - m[2] * m[6]) * inv,
      (m[2] * m[3] - m[0] * m[5]) * inv,
      (m[3] * m[7] - m[4] * m[6]) * inv,
      (m[1] * m[6] - m[0] * m[7]) * inv,
      (m[0] * m[4] - m[1] * m[3]) * inv
    ],
    isValid: true
  };
}

export function mat4Mul(a: number[], b: number[]): number[] {
  const out = new Array(16).fill(0);
  for (let i = 0; i < 4; i += 1) {
    for (let j = 0; j < 4; j += 1) {
      out[i + j * 4] =
        a[i] * b[j * 4] +
        a[i + 4] * b[j * 4 + 1] +
        a[i + 8] * b[j * 4 + 2] +
        a[i + 12] * b[j * 4 + 3];
    }
  }
  return out;
}

export function mat4Transpose(m: number[]): number[] {
  return [
    m[0], m[4], m[8], m[12],
    m[1], m[5], m[9], m[13],
    m[2], m[6], m[10], m[14],
    m[3], m[7], m[11], m[15]
  ];
}

export function mat4Determinant(m: number[]): number {
  const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
  const a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
  const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
  const a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];
  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;
  return b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
}

export function mat4Invert(m: number[]): { value: number[]; isValid: boolean } {
  const out = new Array(16).fill(0);
  const a00 = m[0];
  const a01 = m[1];
  const a02 = m[2];
  const a03 = m[3];
  const a10 = m[4];
  const a11 = m[5];
  const a12 = m[6];
  const a13 = m[7];
  const a20 = m[8];
  const a21 = m[9];
  const a22 = m[10];
  const a23 = m[11];
  const a30 = m[12];
  const a31 = m[13];
  const a32 = m[14];
  const a33 = m[15];

  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;

  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!det || !Number.isFinite(det)) {
    return { value: new Array(16).fill(0), isValid: false };
  }
  det = 1.0 / det;

  out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
  out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
  out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
  out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
  out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
  out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;

  return { value: out, isValid: true };
}

export function mat4Compose(translation: number[], rotation: number[], scale: number[]): number[] {
  const [tx, ty, tz] = translation;
  const [qx, qy, qz, qw] = rotation;
  const [sx, sy, sz] = scale;
  const x2 = qx + qx;
  const y2 = qy + qy;
  const z2 = qz + qz;
  const xx = qx * x2;
  const xy = qx * y2;
  const xz = qx * z2;
  const yy = qy * y2;
  const yz = qy * z2;
  const zz = qz * z2;
  const wx = qw * x2;
  const wy = qw * y2;
  const wz = qw * z2;
  return [
    (1 - (yy + zz)) * sx,
    (xy + wz) * sx,
    (xz - wy) * sx,
    0,
    (xy - wz) * sy,
    (1 - (xx + zz)) * sy,
    (yz + wx) * sy,
    0,
    (xz + wy) * sz,
    (yz - wx) * sz,
    (1 - (xx + yy)) * sz,
    0,
    tx,
    ty,
    tz,
    1
  ];
}

export function mat4Decompose(mat: number[]): { translation: number[]; rotation: number[]; scale: number[] } {
  // Per spec: the bottom row is ignored, translation is always emitted, and
  // degenerate scales (NaN/infinite/zero column lengths) are emitted as-is
  // with an identity rotation.
  const translationOut = [mat[12], mat[13], mat[14]];
  const sx = Math.hypot(mat[0], mat[1], mat[2]);
  const sy = Math.hypot(mat[4], mat[5], mat[6]);
  const sz = Math.hypot(mat[8], mat[9], mat[10]);
  if (!Number.isFinite(sx) || !Number.isFinite(sy) || !Number.isFinite(sz) || sx === 0 || sy === 0 || sz === 0) {
    return { translation: translationOut, rotation: [0, 0, 0, 1], scale: [sx, sy, sz] };
  }
  let b00 = mat[0] / sx;
  let b10 = mat[1] / sx;
  let b20 = mat[2] / sx;
  let b01 = mat[4] / sy;
  let b11 = mat[5] / sy;
  let b21 = mat[6] / sy;
  let b02 = mat[8] / sz;
  let b12 = mat[9] / sz;
  let b22 = mat[10] / sz;
  const det = b00 * (b11 * b22 - b12 * b21) - b01 * (b10 * b22 - b12 * b20) + b02 * (b10 * b21 - b11 * b20);
  const translation = translationOut;
  let scale = [sx, sy, sz];
  if (det < 0) {
    scale = [-sx, sy, sz];
    b00 = -b00;
    b10 = -b10;
    b20 = -b20;
  }
  const trace = b00 + b11 + b22;
  let rotation: number[];
  if (trace > 0) {
    const s = Math.sqrt(trace + 1) * 2;
    rotation = [(b21 - b12) / s, (b02 - b20) / s, (b10 - b01) / s, 0.25 * s];
  } else if (b00 > b11 && b00 > b22) {
    const s = Math.sqrt(1 + b00 - b11 - b22) * 2;
    rotation = [0.25 * s, (b01 + b10) / s, (b02 + b20) / s, (b21 - b12) / s];
  } else if (b11 > b22) {
    const s = Math.sqrt(1 + b11 - b00 - b22) * 2;
    rotation = [(b01 + b10) / s, 0.25 * s, (b12 + b21) / s, (b02 - b20) / s];
  } else {
    const s = Math.sqrt(1 + b22 - b00 - b11) * 2;
    rotation = [(b02 + b20) / s, (b12 + b21) / s, 0.25 * s, (b10 - b01) / s];
  }
  return { translation, rotation: quatNormalize(rotation), scale };
}

// math/transform (KHR_interactivity spec L1652-L1683): vector `a` times
// column-major square matrix `b` of the matching dimension -- float2 by
// float2x2, float3 by float3x3, float4 by float4x4 (matrix length 4/9/16
// selects the overload). There is no implicit homogeneous w: a float3 is NOT
// transformed by a float4x4.
export function transformVec(vec: number[], mat: number[]): number[] {
  const n = vec.length;
  const out: number[] = [];
  for (let row = 0; row < n; row += 1) {
    let sum = 0;
    for (let col = 0; col < n; col += 1) {
      sum += mat[col * n + row] * vec[col];
    }
    out.push(sum);
  }
  return out;
}

// Spec L2039-L2073: no normalization (the axis is assumed unit); NaN/Inf propagate.
export function quatFromAxisAngle(axis: number[], angle: number): number[] {
  const half = 0.5 * angle;
  const s = Math.sin(half);
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(half)];
}

// Spec L2074-L2113: |w| close to one => angle 0 and an axis-aligned unit axis;
// otherwise axis = xyz / sqrt(1 - w^2), angle = 2 * acos(w). The input is not
// normalized and NaN/Inf propagate.
export function quatToAxisAngle(quat: number[]): { axis: number[]; angle: number } {
  const w = quat[3];
  if (Math.abs(Math.abs(w) - 1) < 5e-9) {
    return { axis: [1, 0, 0], angle: 0 };
  }
  const s = Math.sqrt(1 - w * w);
  return { axis: [quat[0] / s, quat[1] / s, quat[2] / s], angle: 2 * Math.acos(w) };
}

// A unit vector perpendicular to `a` (cross with the axis `a` is least aligned with).
export function perpendicularUnit(a: number[]): number[] {
  const ax = Math.abs(a[0]);
  const ay = Math.abs(a[1]);
  const az = Math.abs(a[2]);
  const axis = ax <= ay && ax <= az ? [1, 0, 0] : ay <= az ? [0, 1, 0] : [0, 0, 1];
  return normalizeOrZero(crossVec3(a, axis));
}

// math/normalize's value output: divide by the length, or all positive zeros
// when the length is zero, NaN or infinite (spec L1540).
export function normalizeOrZero(v: number[]): number[] {
  const len = Math.hypot(...v);
  if (!(len > 0) || len === Infinity) {
    return v.map(() => 0);
  }
  return v.map((x) => x / len);
}

// Spec L2114-L2159. Inputs are assumed unit and are not normalized; NaN/Inf propagate.
export function quatFromDirections(a: number[], b: number[]): number[] {
  const EPS = 1e-6; // implementation-defined "close to" threshold
  const c = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  if (c > 1 - EPS) {
    return [0, 0, 0, 1];
  }
  if (c < -1 + EPS) {
    const p = perpendicularUnit(a);
    return [p[0], p[1], p[2], 0];
  }
  const r = normalizeOrZero(crossVec3(a, b));
  const k = Math.sqrt(0.5 - 0.5 * c);
  return [r[0] * k, r[1] * k, r[2] * k, Math.sqrt(0.5 + 0.5 * c)];
}

export function quatFromUpForward(up: number[], forward: number[]): number[] {
  // Spec L2160-L2200: inputs are assumed unit and are not normalized.
  const r = forward;
  const y = up;
  const cross = crossVec3(y, r);
  // colinear (within an implementation-defined threshold): any unit vector perpendicular to r
  const s = Math.hypot(cross[0], cross[1], cross[2]) < 1e-5 ? perpendicularUnit(r) : normalizeOrZero(cross);
  const t = crossVec3(r, s);
  const m00 = s[0], m01 = t[0], m02 = r[0];
  const m10 = s[1], m11 = t[1], m12 = r[1];
  const m20 = s[2], m21 = t[2], m22 = r[2];
  const trace = m00 + m11 + m22;
  let q: number[];
  if (trace > 0) {
    const s2 = Math.sqrt(trace + 1) * 2;
    q = [(m21 - m12) / s2, (m02 - m20) / s2, (m10 - m01) / s2, 0.25 * s2];
  } else if (m00 > m11 && m00 > m22) {
    const s2 = Math.sqrt(1 + m00 - m11 - m22) * 2;
    q = [0.25 * s2, (m01 + m10) / s2, (m02 + m20) / s2, (m21 - m12) / s2];
  } else if (m11 > m22) {
    const s2 = Math.sqrt(1 + m11 - m00 - m22) * 2;
    q = [(m01 + m10) / s2, 0.25 * s2, (m12 + m21) / s2, (m02 - m20) / s2];
  } else {
    const s2 = Math.sqrt(1 + m22 - m00 - m11) * 2;
    q = [(m02 + m20) / s2, (m12 + m21) / s2, 0.25 * s2, (m10 - m01) / s2];
  }
  return quatNormalize(q);
}

export function quatAngleBetween(a: number[], b: number[]): number {
  // Spec L2002-L2038: 2 * acos(a . b); inputs are assumed unit and are not normalized.
  let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  if (dot > 1 && dot < 1 + 1e-6) dot = 1; // absorb rounding of unit inputs
  if (dot < -1 && dot > -1 - 1e-6) dot = -1;
  return 2 * Math.acos(dot);
}

export function normalizeVec3(a: number[]): number[] {
  const len = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / len, a[1] / len, a[2] / len];
}

export function crossVec3(a: number[], b: number[]): number[] {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
}

export function rotate2D(v: number[], angle: number): number[] {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [v[0] * c - v[1] * s, v[0] * s + v[1] * c];
}

// Cubic-bezier easing (CSS-style control points), solved by bisection on the
// parametric x(s) curve to find s such that x(s) = t, then evaluating y(s).
export function cubicBezierEase(t: number, p1: [number, number], p2: [number, number]): number {
  if (t <= 0) {
    return 0;
  }
  if (t >= 1) {
    return 1;
  }
  const sample = (s: number, c1: number, c2: number) => {
    const u = 1 - s;
    return 3 * u * u * s * c1 + 3 * u * s * s * c2 + s * s * s;
  };
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 48; i += 1) {
    const mid = (lo + hi) / 2;
    if (sample(mid, p1[0], p2[0]) < t) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return sample((lo + hi) / 2, p1[1], p2[1]);
}
