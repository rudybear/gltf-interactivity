// Pure math helpers, ported by transcription from packages/runtime-py/src/py/
// gltfi_runtime/kmath.py (itself a transcription of packages/kernel/src/
// math.ts — the ultimate oracle; see that file's header for the
// quaternion/matrix algebra, spherical interpolation, and easing it
// implements). Vectors/matrices are 0-based double[] arrays, matching both
// oracles' 0-based indexing exactly (no index-base conversion needed, unlike
// this repo's Lua backend). Column-major, same as the TS source. Multi-output
// helpers return C# named ValueTuples (mirrors math.ts's own object-literal
// return shape / kmath.py's dict return shape).
using System;

namespace GltfiRuntime;

public static class KMath
{
    // Math.hypot semantics (spec math/length, L1481-L1521): any infinite component
    // gives +Infinity even next to a NaN; otherwise any NaN gives NaN; all zeros
    // give +0; finite components are scaled by the largest magnitude so the sum
    // of squares neither overflows nor underflows.
    public static double Hypot(params double[] args)
    {
        bool isNaN = false;
        double max = 0.0;
        for (int i = 0; i < args.Length; i++)
        {
            double v = args[i];
            if (double.IsInfinity(v))
            {
                return double.PositiveInfinity;
            }
            if (double.IsNaN(v))
            {
                isNaN = true;
            }
            else
            {
                double av = Math.Abs(v);
                if (av > max)
                {
                    max = av;
                }
            }
        }
        if (isNaN)
        {
            return double.NaN;
        }
        if (max == 0.0)
        {
            return 0.0;
        }
        double sum = 0.0;
        for (int i = 0; i < args.Length; i++)
        {
            double r = args[i] / max;
            sum += r * r;
        }
        return Math.Sqrt(sum) * max;
    }

    public static double[] QuatNormalize(double[] q)
    {
        double len_ = Hypot(q[0], q[1], q[2], q[3]);
        if (len_ == 0)
        {
            len_ = 1;
        }
        return new double[] { q[0] / len_, q[1] / len_, q[2] / len_, q[3] / len_ };
    }

    public static double[] QuatMul(double[] a, double[] b)
    {
        double ax = a[0], ay = a[1], az = a[2], aw = a[3];
        double bx = b[0], by = b[1], bz = b[2], bw = b[3];
        return new double[]
        {
            aw * bx + ax * bw + ay * bz - az * by,
            aw * by - ax * bz + ay * bw + az * bx,
            aw * bz + ax * by - ay * bx + az * bw,
            aw * bw - ax * bx - ay * by - az * bz,
        };
    }

    // math/slerp for float2 and float3 only (spec L1684-L1748); mirrors kernel
    // vectorSlerp (packages/kernel/src/math.ts) line for line.
    public static double[] VectorSlerp(double[] a, double[] b, double t)
    {
        const double EPS = 1e-6; // implementation-defined "close to" threshold
        double la = Hypot(a);
        double lb = Hypot(b);
        double[] Lerp()
        {
            var o = new double[a.Length];
            for (int i = 0; i < a.Length; i++)
            {
                o[i] = (1 - t) * a[i] + t * (i < b.Length ? b[i] : 0);
            }
            return o;
        }
        // Step 2 (spec L1696, L1727): zero-length fallback to plain lerp.
        if (la < EPS || lb < EPS)
        {
            return Lerp();
        }
        var na = new double[a.Length];
        for (int i = 0; i < a.Length; i++) na[i] = a[i] / la;
        var nb = new double[b.Length];
        for (int i = 0; i < b.Length; i++) nb[i] = b[i] / lb;
        double L = (1 - t) * la + t * lb;
        if (a.Length == 2)
        {
            // float2 algorithm (spec L1688-L1717): signed angle, 2D rotation of a-hat.
            double theta = Math.Acos(na[0] * nb[0] + na[1] * nb[1]);
            if (na[0] * nb[1] - na[1] * nb[0] < 0)
            {
                theta = -theta;
            }
            double c2 = Math.Cos(t * theta);
            double s2 = Math.Sin(t * theta);
            return new[] { (na[0] * c2 - na[1] * s2) * L, (na[0] * s2 + na[1] * c2) * L };
        }
        // float3 algorithm (spec L1719-L1748).
        double d = na[0] * nb[0] + na[1] * nb[1] + na[2] * nb[2];
        if (d > 1 - EPS)
        {
            return Lerp(); // step 5
        }
        double[] r;
        if (d < -1 + EPS)
        {
            // step 6: any unit vector perpendicular to a-hat (cross with the least-aligned axis).
            double ax = Math.Abs(na[0]), ay = Math.Abs(na[1]), az = Math.Abs(na[2]);
            double[] axis = ax <= ay && ax <= az ? new double[] { 1, 0, 0 } : ay <= az ? new double[] { 0, 1, 0 } : new double[] { 0, 0, 1 };
            r = new[]
            {
                na[1] * axis[2] - na[2] * axis[1],
                na[2] * axis[0] - na[0] * axis[2],
                na[0] * axis[1] - na[1] * axis[0]
            };
        }
        else
        {
            r = new[]
            {
                na[1] * nb[2] - na[2] * nb[1],
                na[2] * nb[0] - na[0] * nb[2],
                na[0] * nb[1] - na[1] * nb[0]
            };
        }
        double rl = Hypot(r);
        for (int i = 0; i < 3; i++) r[i] /= rl;
        // steps 8-10: rotate a-hat about r by c*acos(d) (Rodrigues), scale by L.
        double angle = t * Math.Acos(Math.Max(-1, Math.Min(1, d)));
        double cs = Math.Cos(angle);
        double sn = Math.Sin(angle);
        double[] rxa = { r[1] * na[2] - r[2] * na[1], r[2] * na[0] - r[0] * na[2], r[0] * na[1] - r[1] * na[0] };
        double rda = r[0] * na[0] + r[1] * na[1] + r[2] * na[2];
        var res = new double[3];
        for (int i = 0; i < 3; i++)
        {
            res[i] = (na[i] * cs + rxa[i] * sn + r[i] * rda * (1 - cs)) * L;
        }
        return res;
    }

    // Spec L2226-L2275: no normalization; d < 0 flips b; d close to one -> linear
    // weights; NaN/Inf propagate.
    public static double[] QuatSlerp(double[] a, double[] b, double t)
    {
        double d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
        double bx = b[0], by = b[1], bz = b[2], bw = b[3];
        if (d < 0)
        {
            d = -d;
            bx = -bx;
            by = -by;
            bz = -bz;
            bw = -bw;
        }
        double ka, kb;
        if (d > 0.9995)
        {
            ka = 1 - t;
            kb = t;
        }
        else
        {
            double omega = Numeric.SafeAcos(d);
            double so = Math.Sin(omega);
            ka = Math.Sin(omega * (1 - t)) / so;
            kb = Math.Sin(omega * t) / so;
        }
        return new double[]
        {
            a[0] * ka + bx * kb,
            a[1] * ka + by * kb,
            a[2] * ka + bz * kb,
            a[3] * ka + bw * kb,
        };
    }

    public static double[] Mat4Identity()
    {
        return new double[] { 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1 };
    }

    public static double[] Mat2Mul(double[] a, double[] b)
    {
        return new double[]
        {
            a[0] * b[0] + a[2] * b[1],
            a[1] * b[0] + a[3] * b[1],
            a[0] * b[2] + a[2] * b[3],
            a[1] * b[2] + a[3] * b[3],
        };
    }

    public static double Mat2Determinant(double[] m)
    {
        return m[0] * m[3] - m[1] * m[2];
    }

    public static (double[] Value, bool IsValid) Mat2Invert(double[] m)
    {
        double det = Mat2Determinant(m);
        if (det == 0 || double.IsNaN(det) || double.IsInfinity(det))
        {
            // spec L1790-L1795: all positive zeros
            return (new double[4], false);
        }
        double inv = 1 / det;
        return (new double[] { m[3] * inv, -m[1] * inv, -m[2] * inv, m[0] * inv }, true);
    }

    public static double[] Mat3Mul(double[] a, double[] b)
    {
        double[] outv = new double[9];
        for (int i = 0; i < 3; i++)
        {
            for (int j = 0; j < 3; j++)
            {
                outv[i + j * 3] = a[i] * b[j * 3] + a[i + 3] * b[j * 3 + 1] + a[i + 6] * b[j * 3 + 2];
            }
        }
        return outv;
    }

    public static double Mat3Determinant(double[] m)
    {
        return m[0] * (m[4] * m[8] - m[5] * m[7]) - m[3] * (m[1] * m[8] - m[2] * m[7]) + m[6] * (m[1] * m[5] - m[2] * m[4]);
    }

    public static (double[] Value, bool IsValid) Mat3Invert(double[] m)
    {
        double det = Mat3Determinant(m);
        if (det == 0 || double.IsNaN(det) || double.IsInfinity(det))
        {
            return (new double[9], false); // spec L1790-L1795: all positive zeros
        }
        double inv = 1 / det;
        double[] value = new double[]
        {
            (m[4] * m[8] - m[5] * m[7]) * inv,
            (m[2] * m[7] - m[1] * m[8]) * inv,
            (m[1] * m[5] - m[2] * m[4]) * inv,
            (m[5] * m[6] - m[3] * m[8]) * inv,
            (m[0] * m[8] - m[2] * m[6]) * inv,
            (m[2] * m[3] - m[0] * m[5]) * inv,
            (m[3] * m[7] - m[4] * m[6]) * inv,
            (m[1] * m[6] - m[0] * m[7]) * inv,
            (m[0] * m[4] - m[1] * m[3]) * inv,
        };
        return (value, true);
    }

    public static double[] Mat4Mul(double[] a, double[] b)
    {
        double[] outv = new double[16];
        for (int i = 0; i < 4; i++)
        {
            for (int j = 0; j < 4; j++)
            {
                outv[i + j * 4] =
                    a[i] * b[j * 4] + a[i + 4] * b[j * 4 + 1] + a[i + 8] * b[j * 4 + 2] + a[i + 12] * b[j * 4 + 3];
            }
        }
        return outv;
    }

    public static double[] Mat4Transpose(double[] m)
    {
        return new double[]
        {
            m[0], m[4], m[8], m[12],
            m[1], m[5], m[9], m[13],
            m[2], m[6], m[10], m[14],
            m[3], m[7], m[11], m[15],
        };
    }

    public static double Mat4Determinant(double[] m)
    {
        double a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
        double a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
        double a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
        double a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];
        double b00 = a00 * a11 - a01 * a10;
        double b01 = a00 * a12 - a02 * a10;
        double b02 = a00 * a13 - a03 * a10;
        double b03 = a01 * a12 - a02 * a11;
        double b04 = a01 * a13 - a03 * a11;
        double b05 = a02 * a13 - a03 * a12;
        double b06 = a20 * a31 - a21 * a30;
        double b07 = a20 * a32 - a22 * a30;
        double b08 = a20 * a33 - a23 * a30;
        double b09 = a21 * a32 - a22 * a31;
        double b10 = a21 * a33 - a23 * a31;
        double b11 = a22 * a33 - a23 * a32;
        return b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    }

    public static (double[] Value, bool IsValid) Mat4Invert(double[] m)
    {
        double a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
        double a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
        double a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
        double a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];

        double b00 = a00 * a11 - a01 * a10;
        double b01 = a00 * a12 - a02 * a10;
        double b02 = a00 * a13 - a03 * a10;
        double b03 = a01 * a12 - a02 * a11;
        double b04 = a01 * a13 - a03 * a11;
        double b05 = a02 * a13 - a03 * a12;
        double b06 = a20 * a31 - a21 * a30;
        double b07 = a20 * a32 - a22 * a30;
        double b08 = a20 * a33 - a23 * a30;
        double b09 = a21 * a32 - a22 * a31;
        double b10 = a21 * a33 - a23 * a31;
        double b11 = a22 * a33 - a23 * a32;

        double det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
        // Spec L1790-L1795: zero, NaN or infinite determinant -> isValid false and an
        // all-positive-zero matrix (same rule as Mat2Invert/Mat3Invert).
        if (det == 0 || double.IsNaN(det) || double.IsInfinity(det))
        {
            return (new double[16], false);
        }
        det = 1.0 / det;

        double[] outv = new double[16];
        outv[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
        outv[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
        outv[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
        outv[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
        outv[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
        outv[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
        outv[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
        outv[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
        outv[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
        outv[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
        outv[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
        outv[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
        outv[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
        outv[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
        outv[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
        outv[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
        return (outv, true);
    }

    public static double[] Mat4Compose(double[] translation, double[] rotation, double[] scale)
    {
        double tx = translation[0], ty = translation[1], tz = translation[2];
        double qx = rotation[0], qy = rotation[1], qz = rotation[2], qw = rotation[3];
        double sx = scale[0], sy = scale[1], sz = scale[2];
        double x2 = qx + qx;
        double y2 = qy + qy;
        double z2 = qz + qz;
        double xx = qx * x2;
        double xy = qx * y2;
        double xz = qx * z2;
        double yy = qy * y2;
        double yz = qy * z2;
        double zz = qz * z2;
        double wx = qw * x2;
        double wy = qw * y2;
        double wz = qw * z2;
        return new double[]
        {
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
            1,
        };
    }

    private static bool Finite(double x)
    {
        return !double.IsNaN(x) && !double.IsInfinity(x);
    }

    // Spec L1884: outputs translation, rotation, scale only (no isValid).
    public static (double[] Translation, double[] Rotation, double[] Scale) Mat4Decompose(double[] mat)
    {
        double[] translationOut = new double[] { mat[12], mat[13], mat[14] };
        double sx = Hypot(mat[0], mat[1], mat[2]);
        double sy = Hypot(mat[4], mat[5], mat[6]);
        double sz = Hypot(mat[8], mat[9], mat[10]);

        if (!Finite(sx) || !Finite(sy) || !Finite(sz) || sx == 0 || sy == 0 || sz == 0)
        {
            return (translationOut, new double[] { 0, 0, 0, 1 }, new double[] { sx, sy, sz });
        }
        double b00 = mat[0] / sx;
        double b10 = mat[1] / sx;
        double b20 = mat[2] / sx;
        double b01 = mat[4] / sy;
        double b11 = mat[5] / sy;
        double b21 = mat[6] / sy;
        double b02 = mat[8] / sz;
        double b12 = mat[9] / sz;
        double b22 = mat[10] / sz;
        double det = b00 * (b11 * b22 - b12 * b21) - b01 * (b10 * b22 - b12 * b20) + b02 * (b10 * b21 - b11 * b20);
        double[] scale = new double[] { sx, sy, sz };
        if (det < 0)
        {
            scale = new double[] { -sx, sy, sz };
            b00 = -b00;
            b10 = -b10;
            b20 = -b20;
        }
        double trace = b00 + b11 + b22;
        double[] rotation;
        if (trace > 0)
        {
            double s = Numeric.SafeSqrt(trace + 1) * 2;
            rotation = new double[] { (b21 - b12) / s, (b02 - b20) / s, (b10 - b01) / s, 0.25 * s };
        }
        else if (b00 > b11 && b00 > b22)
        {
            double s = Numeric.SafeSqrt(1 + b00 - b11 - b22) * 2;
            rotation = new double[] { 0.25 * s, (b01 + b10) / s, (b02 + b20) / s, (b21 - b12) / s };
        }
        else if (b11 > b22)
        {
            double s = Numeric.SafeSqrt(1 + b11 - b00 - b22) * 2;
            rotation = new double[] { (b01 + b10) / s, 0.25 * s, (b12 + b21) / s, (b02 - b20) / s };
        }
        else
        {
            double s = Numeric.SafeSqrt(1 + b22 - b00 - b11) * 2;
            rotation = new double[] { (b02 + b20) / s, (b12 + b21) / s, 0.25 * s, (b10 - b01) / s };
        }
        return (translationOut, QuatNormalize(rotation), scale);
    }

    // math/transform (spec L1652-L1683): vec is float2/3/4, mat the matching
    // column-major float2x2/3x3/4x4; out[row] = sum_col mat[col*n+row]*vec[col].
    public static double[] TransformVec(double[] vec, double[] mat)
    {
        int n = vec.Length;
        var o = new double[n];
        for (int row = 0; row < n; row++)
        {
            double sum = 0;
            for (int col = 0; col < n; col++)
            {
                sum += mat[col * n + row] * vec[col];
            }
            o[row] = sum;
        }
        return o;
    }

    // Spec L2039-L2073: no normalization (the axis is assumed unit); NaN/Inf propagate.
    public static double[] QuatFromAxisAngle(double[] axis, double angle)
    {
        double half = 0.5 * angle;
        double s = Math.Sin(half);
        return new double[] { axis[0] * s, axis[1] * s, axis[2] * s, Math.Cos(half) };
    }

    // Spec L2074-L2113: |w| close to one -> angle 0 and an axis-aligned unit axis;
    // otherwise axis = xyz / sqrt(1 - w^2), angle = 2 * acos(w). No normalization.
    public static (double[] Axis, double Angle) QuatToAxisAngle(double[] quat)
    {
        double w = quat[3];
        if (Math.Abs(Math.Abs(w) - 1) < 5e-9)
        {
            return (new double[] { 1, 0, 0 }, 0.0);
        }
        double s = Numeric.SafeSqrt(1 - w * w);
        return (new double[] { quat[0] / s, quat[1] / s, quat[2] / s }, 2 * Numeric.SafeAcos(w));
    }

    public static double[] NormalizeVec3(double[] a)
    {
        double len_ = Hypot(a[0], a[1], a[2]);
        if (len_ == 0)
        {
            len_ = 1;
        }
        return new double[] { a[0] / len_, a[1] / len_, a[2] / len_ };
    }

    public static double[] CrossVec3(double[] a, double[] b)
    {
        return new double[]
        {
            a[1] * b[2] - a[2] * b[1],
            a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0],
        };
    }

    // math/normalize's value output: x / length, or all positive zeros when the
    // length is zero, NaN or infinite (spec L1540).
    public static double[] NormalizeOrZero(double[] v)
    {
        double len_ = Hypot(v);
        var o = new double[v.Length];
        if (!(len_ > 0) || double.IsInfinity(len_))
        {
            return o;
        }
        for (int i = 0; i < v.Length; i++)
        {
            o[i] = v[i] / len_;
        }
        return o;
    }

    // A unit vector perpendicular to a (cross with the axis a is least aligned with).
    public static double[] PerpendicularUnit(double[] a)
    {
        double ax = Math.Abs(a[0]), ay = Math.Abs(a[1]), az = Math.Abs(a[2]);
        double[] axis = ax <= ay && ax <= az ? new double[] { 1, 0, 0 } : ay <= az ? new double[] { 0, 1, 0 } : new double[] { 0, 0, 1 };
        return NormalizeOrZero(CrossVec3(a, axis));
    }

    // Spec L2114-L2159. Inputs are assumed unit and are not normalized; NaN/Inf propagate.
    public static double[] QuatFromDirections(double[] a, double[] b)
    {
        const double EPS = 1e-6; // implementation-defined "close to" threshold
        double c = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
        if (c > 1 - EPS)
        {
            return new double[] { 0, 0, 0, 1 };
        }
        if (c < -1 + EPS)
        {
            double[] p = PerpendicularUnit(a);
            return new double[] { p[0], p[1], p[2], 0 };
        }
        double[] r = NormalizeOrZero(CrossVec3(a, b));
        double k = Numeric.SafeSqrt(0.5 - 0.5 * c);
        return new double[] { r[0] * k, r[1] * k, r[2] * k, Numeric.SafeSqrt(0.5 + 0.5 * c) };
    }

    public static double[] QuatFromUpForward(double[] up, double[] forward)
    {
        // Spec L2160-L2200: inputs are assumed unit and are not normalized.
        double[] r = forward;
        double[] y = up;
        double[] cross = CrossVec3(y, r);
        // colinear: any unit vector perpendicular to r
        double[] s = Hypot(cross[0], cross[1], cross[2]) < 1e-5 ? PerpendicularUnit(r) : NormalizeOrZero(cross);
        double[] t = CrossVec3(r, s);
        double m00 = s[0], m01 = t[0], m02 = r[0];
        double m10 = s[1], m11 = t[1], m12 = r[1];
        double m20 = s[2], m21 = t[2], m22 = r[2];
        double trace = m00 + m11 + m22;
        double[] q;
        if (trace > 0)
        {
            double s2 = Numeric.SafeSqrt(trace + 1) * 2;
            q = new double[] { (m21 - m12) / s2, (m02 - m20) / s2, (m10 - m01) / s2, 0.25 * s2 };
        }
        else if (m00 > m11 && m00 > m22)
        {
            double s2 = Numeric.SafeSqrt(1 + m00 - m11 - m22) * 2;
            q = new double[] { 0.25 * s2, (m01 + m10) / s2, (m02 + m20) / s2, (m21 - m12) / s2 };
        }
        else if (m11 > m22)
        {
            double s2 = Numeric.SafeSqrt(1 + m11 - m00 - m22) * 2;
            q = new double[] { (m01 + m10) / s2, 0.25 * s2, (m12 + m21) / s2, (m02 - m20) / s2 };
        }
        else
        {
            double s2 = Numeric.SafeSqrt(1 + m22 - m00 - m11) * 2;
            q = new double[] { (m02 + m20) / s2, (m12 + m21) / s2, 0.25 * s2, (m10 - m01) / s2 };
        }
        return QuatNormalize(q);
    }

    public static double QuatAngleBetween(double[] a, double[] b)
    {
        // Spec L2002-L2038: 2 * acos(a . b); inputs are assumed unit and are not normalized.
        double dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
        if (dot > 1 && dot < 1 + 1e-6) dot = 1; // absorb rounding of unit inputs
        if (dot < -1 && dot > -1 - 1e-6) dot = -1;
        return 2 * Numeric.SafeAcos(dot);
    }

    public static double[] Rotate2D(double[] v, double angle)
    {
        double c = Math.Cos(angle);
        double s = Math.Sin(angle);
        return new double[] { v[0] * c - v[1] * s, v[0] * s + v[1] * c };
    }

    private static double CubicBezierSample(double s, double c1, double c2)
    {
        double u = 1 - s;
        return 3 * u * u * s * c1 + 3 * u * s * s * c2 + s * s * s;
    }

    public static double CubicBezierEase(double t, double[] p1, double[] p2)
    {
        if (t <= 0)
        {
            return 0.0;
        }
        if (t >= 1)
        {
            return 1.0;
        }

        double lo = 0.0, hi = 1.0;
        for (int i = 0; i < 48; i++)
        {
            double mid = (lo + hi) / 2;
            if (CubicBezierSample(mid, p1[0], p2[0]) < t)
            {
                lo = mid;
            }
            else
            {
                hi = mid;
            }
        }
        return CubicBezierSample((lo + hi) / 2, p1[1], p2[1]);
    }
}
