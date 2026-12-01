// glTF asset version helpers (glTF 2.1 draft, "Asset" section).
//
// Grammar: <major>.<minor>, each component either "0" or a non-zero digit
// followed by up to eight more digits (0..999999999, no leading zeros).

export type GltfVersion = { major: number; minor: number };

const VERSION_RE = /^(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})$/;

/** True iff `value` is a string conforming to the asset version grammar. */
export function isValidVersion(value: unknown): value is string {
  return typeof value === "string" && VERSION_RE.test(value);
}

/** Parse a version string; returns undefined when it does not match the grammar. */
export function tryParseVersion(value: unknown): GltfVersion | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const m = VERSION_RE.exec(value);
  return m ? { major: Number(m[1]), minor: Number(m[2]) } : undefined;
}

/** Parse a version string; throws on grammar violations. */
export function parseVersion(value: unknown): GltfVersion {
  const v = tryParseVersion(value);
  if (!v) {
    throw new Error(`Invalid glTF version string ${JSON.stringify(value)} (expected "<major>.<minor>", no leading zeros).`);
  }
  return v;
}

/** Numeric component-wise comparison ("2.1" < "2.10" < "3.0"). Throws on invalid input. */
export function compareVersions(a: string | GltfVersion, b: string | GltfVersion): -1 | 0 | 1 {
  const va = typeof a === "string" ? parseVersion(a) : a;
  const vb = typeof b === "string" ? parseVersion(b) : b;
  if (va.major !== vb.major) {
    return va.major < vb.major ? -1 : 1;
  }
  if (va.minor !== vb.minor) {
    return va.minor < vb.minor ? -1 : 1;
  }
  return 0;
}

/**
 * True iff the asset declares `asset.minVersion` >= `required`. glTF 2.1
 * core features (visible, emissiveStrength, WebP, quantized attributes, ...)
 * are active only in that case; `asset.version` alone does not activate them.
 * An absent or malformed minVersion yields false.
 */
export function minVersionAtLeast(json: any, required: string): boolean {
  const min = tryParseVersion(json?.asset?.minVersion);
  if (!min) {
    return false;
  }
  return compareVersions(min, required) >= 0;
}
