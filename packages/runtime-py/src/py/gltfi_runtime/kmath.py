# Pure math helpers, ported by transcription from packages/kernel/src/
# math.ts (quaternion/matrix algebra, spherical interpolation, easing).
# Vectors/matrices are plain 0-based Python lists here, matching the TS
# source's 0-based JS arrays exactly (no index-base conversion needed,
# unlike the Lua backend's 1-based tables). Column-major, same as the TS
# source. Multi-output helpers return a plain dict keyed by output-socket
# name (mirrors math.ts's own object-literal return shape verbatim).
import math

from .numeric import fmax, fmin, safe_acos, safe_cos, safe_sin, safe_sqrt


def hypot(*args: float) -> float:
    return math.hypot(*args)


def quat_normalize(q: list) -> list:
    len_ = hypot(q[0], q[1], q[2], q[3])
    if len_ == 0:
        len_ = 1
    return [q[0] / len_, q[1] / len_, q[2] / len_, q[3] / len_]


def quat_mul(a: list, b: list) -> list:
    ax, ay, az, aw = a[0], a[1], a[2], a[3]
    bx, by, bz, bw = b[0], b[1], b[2], b[3]
    return [
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz,
    ]


def vector_slerp(a: list, b: list, t: float) -> list:
    """Spec math/slerp (KHR_interactivity Specification.adoc L1684-L1748): float2 / float3 only."""
    n = len(a)
    la = hypot(*a)
    lb = hypot(*b)
    # L1696-L1698 / L1728-L1730: near-zero length -> (1 - c) * a + c * b.
    if la < 1e-6 or lb < 1e-6:  # same EPS as kernel vectorSlerp
        return [(1 - t) * a[i] + t * b[i] for i in range(n)]
    na = [x / la for x in a]
    nb = [x / lb for x in b]
    mag = (1 - t) * la + t * lb  # L1703 / L1744 (L)
    if n == 2:
        d = fmax(-1, fmin(1, na[0] * nb[0] + na[1] * nb[1]))
        theta = safe_acos(d)  # L1701
        if na[0] * nb[1] - na[1] * nb[0] < 0:  # L1702
            theta = -theta
        c = math.cos(t * theta)
        s = math.sin(t * theta)
        return [(na[0] * c - na[1] * s) * mag, (na[0] * s + na[1] * c) * mag]  # L1707-L1708
    d = na[0] * nb[0] + na[1] * nb[1] + na[2] * nb[2]  # L1733
    if d > 1 - 1e-6:  # L1735-L1737
        return [(1 - t) * a[i] + t * b[i] for i in range(n)]
    if d < -1 + 1e-6:  # L1738-L1739: any unit vector perpendicular to a-hat
        ax, ay, az = abs(na[0]), abs(na[1]), abs(na[2])  # least-aligned axis, as kernel
        axis = [1.0, 0.0, 0.0] if ax <= ay and ax <= az else ([0.0, 1.0, 0.0] if ay <= az else [0.0, 0.0, 1.0])
        r = normalize_vec3(cross_vec3(na, axis))
    else:  # L1740-L1741
        r = normalize_vec3(cross_vec3(na, nb))
    angle = t * safe_acos(fmax(-1, fmin(1, d)))  # L1742
    q = quat_from_axis_angle(r, angle)
    # L1744: rotate a-hat by Q, scale by L. v' = v + 2*qw*(q x v) + 2*(q x (q x v))
    qv = q[:3]
    c1 = cross_vec3(qv, na)
    c2 = cross_vec3(qv, c1)
    return [(na[i] + 2 * q[3] * c1[i] + 2 * c2[i]) * mag for i in range(3)]


def quat_slerp(a: list, b: list, t: float) -> list:
    # Spec L2226-L2275: no normalization; d < 0 flips b; d close to one -> linear
    # weights; NaN/Inf propagate.
    d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]
    bx, by, bz, bw = b[0], b[1], b[2], b[3]
    if d < 0:
        d = -d
        bx, by, bz, bw = -bx, -by, -bz, -bw
    if d > 0.9995:
        ka = 1 - t
        kb = t
    else:
        omega = safe_acos(d)
        so = safe_sin(omega)
        ka = safe_sin(omega * (1 - t)) / so
        kb = safe_sin(omega * t) / so
    return [
        a[0] * ka + bx * kb,
        a[1] * ka + by * kb,
        a[2] * ka + bz * kb,
        a[3] * ka + bw * kb,
    ]


def mat4_identity() -> list:
    return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]


def mat2_mul(a: list, b: list) -> list:
    return [
        a[0] * b[0] + a[2] * b[1],
        a[1] * b[0] + a[3] * b[1],
        a[0] * b[2] + a[2] * b[3],
        a[1] * b[2] + a[3] * b[3],
    ]


def mat2_determinant(m: list) -> float:
    return m[0] * m[3] - m[1] * m[2]


def mat2_invert(m: list) -> dict:
    det = mat2_determinant(m)
    if det == 0 or det != det or math.isinf(det):
        # spec L1790-L1795: all positive zeros
        return {"value": [0.0] * 4, "isValid": False}
    inv = 1 / det
    return {"value": [m[3] * inv, -m[1] * inv, -m[2] * inv, m[0] * inv], "isValid": True}


def mat3_mul(a: list, b: list) -> list:
    out = [0.0] * 9
    for i in range(3):
        for j in range(3):
            out[i + j * 3] = a[i] * b[j * 3] + a[i + 3] * b[j * 3 + 1] + a[i + 6] * b[j * 3 + 2]
    return out


def mat3_determinant(m: list) -> float:
    return m[0] * (m[4] * m[8] - m[5] * m[7]) - m[3] * (m[1] * m[8] - m[2] * m[7]) + m[6] * (m[1] * m[5] - m[2] * m[4])


def mat3_invert(m: list) -> dict:
    det = mat3_determinant(m)
    if det == 0 or det != det or math.isinf(det):
        return {"value": [0.0] * 9, "isValid": False}
    inv = 1 / det
    return {
        "value": [
            (m[4] * m[8] - m[5] * m[7]) * inv,
            (m[2] * m[7] - m[1] * m[8]) * inv,
            (m[1] * m[5] - m[2] * m[4]) * inv,
            (m[5] * m[6] - m[3] * m[8]) * inv,
            (m[0] * m[8] - m[2] * m[6]) * inv,
            (m[2] * m[3] - m[0] * m[5]) * inv,
            (m[3] * m[7] - m[4] * m[6]) * inv,
            (m[1] * m[6] - m[0] * m[7]) * inv,
            (m[0] * m[4] - m[1] * m[3]) * inv,
        ],
        "isValid": True,
    }


def mat4_mul(a: list, b: list) -> list:
    out = [0.0] * 16
    for i in range(4):
        for j in range(4):
            out[i + j * 4] = (
                a[i] * b[j * 4] + a[i + 4] * b[j * 4 + 1] + a[i + 8] * b[j * 4 + 2] + a[i + 12] * b[j * 4 + 3]
            )
    return out


def mat4_transpose(m: list) -> list:
    return [
        m[0], m[4], m[8], m[12],
        m[1], m[5], m[9], m[13],
        m[2], m[6], m[10], m[14],
        m[3], m[7], m[11], m[15],
    ]


def mat4_determinant(m: list) -> float:
    a00, a01, a02, a03 = m[0], m[1], m[2], m[3]
    a10, a11, a12, a13 = m[4], m[5], m[6], m[7]
    a20, a21, a22, a23 = m[8], m[9], m[10], m[11]
    a30, a31, a32, a33 = m[12], m[13], m[14], m[15]
    b00 = a00 * a11 - a01 * a10
    b01 = a00 * a12 - a02 * a10
    b02 = a00 * a13 - a03 * a10
    b03 = a01 * a12 - a02 * a11
    b04 = a01 * a13 - a03 * a11
    b05 = a02 * a13 - a03 * a12
    b06 = a20 * a31 - a21 * a30
    b07 = a20 * a32 - a22 * a30
    b08 = a20 * a33 - a23 * a30
    b09 = a21 * a32 - a22 * a31
    b10 = a21 * a33 - a23 * a31
    b11 = a22 * a33 - a23 * a32
    return b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06


def mat4_invert(m: list) -> dict:
    a00, a01, a02, a03 = m[0], m[1], m[2], m[3]
    a10, a11, a12, a13 = m[4], m[5], m[6], m[7]
    a20, a21, a22, a23 = m[8], m[9], m[10], m[11]
    a30, a31, a32, a33 = m[12], m[13], m[14], m[15]

    b00 = a00 * a11 - a01 * a10
    b01 = a00 * a12 - a02 * a10
    b02 = a00 * a13 - a03 * a10
    b03 = a01 * a12 - a02 * a11
    b04 = a01 * a13 - a03 * a11
    b05 = a02 * a13 - a03 * a12
    b06 = a20 * a31 - a21 * a30
    b07 = a20 * a32 - a22 * a30
    b08 = a20 * a33 - a23 * a30
    b09 = a21 * a32 - a22 * a31
    b10 = a21 * a33 - a23 * a31
    b11 = a22 * a33 - a23 * a32

    det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06
    # Spec L1790-L1795: zero, NaN or infinite determinant -> isValid false and an
    # all-positive-zero matrix (same rule as mat2_invert/mat3_invert).
    if det == 0 or det != det or math.isinf(det):
        return {"value": [0.0] * 16, "isValid": False}
    det = 1.0 / det

    out = [0.0] * 16
    out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det
    out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det
    out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det
    out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det
    out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det
    out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det
    out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det
    out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det
    out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det
    out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det
    out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det
    out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det
    out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det
    out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det
    out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det
    out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det
    return {"value": out, "isValid": True}


def mat4_compose(translation: list, rotation: list, scale: list) -> list:
    tx, ty, tz = translation[0], translation[1], translation[2]
    qx, qy, qz, qw = rotation[0], rotation[1], rotation[2], rotation[3]
    sx, sy, sz = scale[0], scale[1], scale[2]
    x2 = qx + qx
    y2 = qy + qy
    z2 = qz + qz
    xx = qx * x2
    xy = qx * y2
    xz = qx * z2
    yy = qy * y2
    yz = qy * z2
    zz = qz * z2
    wx = qw * x2
    wy = qw * y2
    wz = qw * z2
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
        1,
    ]


def mat4_decompose(mat: list) -> dict:
    translation_out = [mat[12], mat[13], mat[14]]
    sx = hypot(mat[0], mat[1], mat[2])
    sy = hypot(mat[4], mat[5], mat[6])
    sz = hypot(mat[8], mat[9], mat[10])

    def finite(x: float) -> bool:
        return x == x and not math.isinf(x)

    if not finite(sx) or not finite(sy) or not finite(sz) or sx == 0 or sy == 0 or sz == 0:
        return {"translation": translation_out, "rotation": [0, 0, 0, 1], "scale": [sx, sy, sz]}
    b00 = mat[0] / sx
    b10 = mat[1] / sx
    b20 = mat[2] / sx
    b01 = mat[4] / sy
    b11 = mat[5] / sy
    b21 = mat[6] / sy
    b02 = mat[8] / sz
    b12 = mat[9] / sz
    b22 = mat[10] / sz
    det = b00 * (b11 * b22 - b12 * b21) - b01 * (b10 * b22 - b12 * b20) + b02 * (b10 * b21 - b11 * b20)
    scale = [sx, sy, sz]
    if det < 0:
        scale = [-sx, sy, sz]
        b00, b10, b20 = -b00, -b10, -b20
    trace = b00 + b11 + b22
    if trace > 0:
        s = safe_sqrt(trace + 1) * 2
        rotation = [(b21 - b12) / s, (b02 - b20) / s, (b10 - b01) / s, 0.25 * s]
    elif b00 > b11 and b00 > b22:
        s = safe_sqrt(1 + b00 - b11 - b22) * 2
        rotation = [0.25 * s, (b01 + b10) / s, (b02 + b20) / s, (b21 - b12) / s]
    elif b11 > b22:
        s = safe_sqrt(1 + b11 - b00 - b22) * 2
        rotation = [(b01 + b10) / s, 0.25 * s, (b12 + b21) / s, (b02 - b20) / s]
    else:
        s = safe_sqrt(1 + b22 - b00 - b11) * 2
        rotation = [(b02 + b20) / s, (b12 + b21) / s, 0.25 * s, (b10 - b01) / s]
    return {"translation": translation_out, "rotation": quat_normalize(rotation), "scale": scale}


def transform_vec(vec: list, mat: list) -> list:
    """Spec math/transform (L1652-L1683): vec (float2/3/4) times dimension-matched column-major
    matrix: out[row] = sum_col mat[col * n + row] * vec[col]. No implicit w."""
    n = len(vec)
    return [sum(mat[col * n + row] * vec[col] for col in range(n)) for row in range(n)]


def quat_from_axis_angle(axis: list, angle: float) -> list:
    # Spec L2039-L2073: no normalization (the axis is assumed unit); NaN/Inf propagate.
    half = 0.5 * angle
    s = safe_sin(half)
    return [axis[0] * s, axis[1] * s, axis[2] * s, safe_cos(half)]


def quat_to_axis_angle(quat: list) -> dict:
    # Spec L2074-L2113: |w| close to one -> angle 0 and an axis-aligned unit
    # axis; otherwise axis = xyz / sqrt(1 - w^2), angle = 2 * acos(w).
    w = quat[3]
    if abs(abs(w) - 1) < 5e-9:
        return {"axis": [1, 0, 0], "angle": 0.0}
    s = safe_sqrt(1 - w * w)
    if s == 0 or s != s:
        nan = float("nan")
        return {"axis": [nan, nan, nan], "angle": 2 * safe_acos(w)}
    return {"axis": [quat[0] / s, quat[1] / s, quat[2] / s], "angle": 2 * safe_acos(w)}


def normalize_vec3(a: list) -> list:
    len_ = hypot(a[0], a[1], a[2])
    if len_ == 0:
        len_ = 1
    return [a[0] / len_, a[1] / len_, a[2] / len_]


def cross_vec3(a: list, b: list) -> list:
    return [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]


def normalize_or_zero(v: list) -> list:
    """math/normalize's value output: x / length, or all positive zeros when the
    length is zero, NaN or infinite (spec L1540)."""
    len_ = hypot(*v)
    if not (len_ > 0) or math.isinf(len_):
        return [0.0] * len(v)
    return [x / len_ for x in v]


def perpendicular_unit(a: list) -> list:
    """A unit vector perpendicular to a (cross with the axis a is least aligned with)."""
    ax, ay, az = abs(a[0]), abs(a[1]), abs(a[2])
    if ax <= ay and ax <= az:
        axis = [1, 0, 0]
    elif ay <= az:
        axis = [0, 1, 0]
    else:
        axis = [0, 0, 1]
    return normalize_or_zero(cross_vec3(a, axis))


def quat_from_directions(a: list, b: list) -> list:
    # Spec L2114-L2159. Inputs are assumed unit and are not normalized; NaN/Inf propagate.
    EPS = 1e-6  # implementation-defined "close to" threshold
    c = a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
    if c > 1 - EPS:
        return [0, 0, 0, 1]
    if c < -1 + EPS:
        p = perpendicular_unit(a)
        return [p[0], p[1], p[2], 0]
    r = normalize_or_zero(cross_vec3(a, b))
    k = safe_sqrt(0.5 - 0.5 * c)
    return [r[0] * k, r[1] * k, r[2] * k, safe_sqrt(0.5 + 0.5 * c)]


def quat_from_up_forward(up: list, forward: list) -> list:
    # Spec L2160-L2200: inputs are assumed unit and are not normalized.
    r = forward
    y = up
    cross = cross_vec3(y, r)
    if hypot(cross[0], cross[1], cross[2]) < 1e-5:
        s = perpendicular_unit(r)  # colinear: any unit vector perpendicular to r
    else:
        s = normalize_or_zero(cross)
    t = cross_vec3(r, s)
    m00, m01, m02 = s[0], t[0], r[0]
    m10, m11, m12 = s[1], t[1], r[1]
    m20, m21, m22 = s[2], t[2], r[2]
    trace = m00 + m11 + m22
    if trace > 0:
        s2 = safe_sqrt(trace + 1) * 2
        q = [(m21 - m12) / s2, (m02 - m20) / s2, (m10 - m01) / s2, 0.25 * s2]
    elif m00 > m11 and m00 > m22:
        s2 = safe_sqrt(1 + m00 - m11 - m22) * 2
        q = [0.25 * s2, (m01 + m10) / s2, (m02 + m20) / s2, (m21 - m12) / s2]
    elif m11 > m22:
        s2 = safe_sqrt(1 + m11 - m00 - m22) * 2
        q = [(m01 + m10) / s2, 0.25 * s2, (m12 + m21) / s2, (m02 - m20) / s2]
    else:
        s2 = safe_sqrt(1 + m22 - m00 - m11) * 2
        q = [(m02 + m20) / s2, (m12 + m21) / s2, 0.25 * s2, (m10 - m01) / s2]
    return quat_normalize(q)


def quat_angle_between(a: list, b: list) -> float:
    # Spec L2002-L2038: 2 * acos(a . b); inputs are assumed unit and are not normalized.
    dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]
    if 1 < dot < 1 + 1e-6:
        dot = 1.0  # absorb rounding of unit inputs
    if -1 - 1e-6 < dot < -1:
        dot = -1.0
    return 2 * safe_acos(dot)


def rotate_2d(v: list, angle: float) -> list:
    c = math.cos(angle)
    s = math.sin(angle)
    return [v[0] * c - v[1] * s, v[0] * s + v[1] * c]


def cubic_bezier_ease(t: float, p1: list, p2: list) -> float:
    if t <= 0:
        return 0.0
    if t >= 1:
        return 1.0

    def sample(s: float, c1: float, c2: float) -> float:
        u = 1 - s
        return 3 * u * u * s * c1 + 3 * u * s * s * c2 + s * s * s

    lo, hi = 0.0, 1.0
    for _ in range(48):
        mid = (lo + hi) / 2
        if sample(mid, p1[0], p2[0]) < t:
            lo = mid
        else:
            hi = mid
    return sample((lo + hi) / 2, p1[1], p2[1])
