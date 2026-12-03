// glTF buffer resolution for the accessor decoders (animation sampling reads
// keyframe accessors straight from buffer bytes). A glTF `buffers[i]` entry
// has exactly one source (glTF 2.0 section 3.6.1.2 / 5.x):
//   - no `uri`            the GLB BIN chunk (buffer 0 of a .glb);
//   - `data:` URI         base64 (or percent-encoded) payload embedded in JSON;
//   - any other URI       an external file, resolved by the host: relative to
//                         the asset's base URI via a caller-supplied loader.
// Environment-neutral (no node/DOM imports): external fetching is delegated
// to `loadExternal`, so a browser host can pass a GLTFLoader-style fetch and a
// node host a filesystem read.

export type BufferBytes = Uint8Array | ArrayBuffer | ArrayBufferView;

function toUint8(bytes: BufferBytes): Uint8Array {
  if (bytes instanceof Uint8Array) {
    return bytes;
  }
  if (bytes instanceof ArrayBuffer) {
    return new Uint8Array(bytes);
  }
  return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64_LOOKUP = (() => {
  const table = new Int16Array(128).fill(-1);
  for (let i = 0; i < B64.length; i += 1) {
    table[B64.charCodeAt(i)] = i;
  }
  table["-".charCodeAt(0)] = 62; // base64url
  table["_".charCodeAt(0)] = 63;
  return table;
})();

function decodeBase64(text: string): Uint8Array {
  const out = new Uint8Array(Math.floor((text.length * 3) / 4));
  let outLen = 0;
  let acc = 0;
  let bits = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    const v = code < 128 ? B64_LOOKUP[code] : -1;
    if (v < 0) {
      continue; // padding and whitespace
    }
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[outLen] = (acc >> bits) & 0xff;
      outLen += 1;
    }
  }
  return out.subarray(0, outLen);
}

// Decodes a `data:[<mediatype>][;base64],<data>` URI; null when `uri` is not
// a data URI or is malformed.
export function decodeDataUri(uri: string): Uint8Array | null {
  const match = /^data:([^,]*),/i.exec(uri);
  if (!match) {
    return null;
  }
  const payload = uri.slice(match[0].length);
  if (/;base64$/i.test(match[1])) {
    return decodeBase64(payload);
  }
  try {
    const raw = decodeURIComponent(payload);
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i += 1) {
      out[i] = raw.charCodeAt(i) & 0xff;
    }
    return out;
  } catch {
    return null;
  }
}

export type ResolveBuffersOptions = {
  // GLB BIN chunk: the data of the (single) `buffers` entry without a `uri`.
  glbBin?: BufferBytes | null;
  // Fetches an external buffer. Receives the buffer's `uri` exactly as written
  // in the JSON (percent-escapes intact; resolve relative to the asset's own
  // location in the callback). A rejected/failed load leaves that buffer null.
  loadExternal?: (uri: string, index: number) => Promise<BufferBytes | null | undefined> | BufferBytes | null | undefined;
};

// Synchronous part: GLB BIN and data URIs. External URIs stay null; use
// resolveGltfBuffers to fill them in.
export function resolveEmbeddedBuffers(gltf: any, glbBin?: BufferBytes | null): Array<Uint8Array | null> {
  const buffers: any[] = Array.isArray(gltf?.buffers) ? gltf.buffers : [];
  return buffers.map((buffer) => {
    const uri = buffer?.uri;
    if (uri === undefined || uri === null) {
      return glbBin ? toUint8(glbBin) : null;
    }
    return typeof uri === "string" ? decodeDataUri(uri) : null;
  });
}

// All buffer sources: GLB BIN chunk, data URIs and (through `loadExternal`)
// external .bin files. Returns one entry per `gltf.buffers[i]`, null where
// the data could not be obtained; never throws.
export async function resolveGltfBuffers(gltf: any, options: ResolveBuffersOptions = {}): Promise<Array<Uint8Array | null>> {
  const resolved = resolveEmbeddedBuffers(gltf, options.glbBin);
  const buffers: any[] = Array.isArray(gltf?.buffers) ? gltf.buffers : [];
  await Promise.all(
    buffers.map(async (buffer, index) => {
      const uri = buffer?.uri;
      if (resolved[index] || typeof uri !== "string" || /^data:/i.test(uri) || !options.loadExternal) {
        return;
      }
      try {
        const bytes = await options.loadExternal(uri, index);
        resolved[index] = bytes ? toUint8(bytes) : null;
      } catch {
        resolved[index] = null;
      }
    })
  );
  return resolved;
}

// DataView wrappers for the accessor decoder (AccessorHost.buffers).
export function bufferViewsOf(buffers: ReadonlyArray<BufferBytes | null | undefined> | null | undefined): Array<DataView | null> | null {
  if (!buffers) {
    return null;
  }
  return buffers.map((bytes) => {
    if (!bytes) {
      return null;
    }
    const u8 = toUint8(bytes);
    return new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  });
}
