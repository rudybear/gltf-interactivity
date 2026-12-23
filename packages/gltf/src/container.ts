// Container-preserving read/write path for glTF/GLB assets. Deliberately
// separate from parseGlb/writeGlb in index.ts (untouched, still used by the
// viewer): those discard everything but the JSON/BIN chunks and always
// re-stringify the whole document, which is fine for rendering but not for
// an editing workflow that must leave everything outside the edited
// subtree byte-identical. See docs' R3 plan, section A2.
//
// The core idea: `parseContainer` keeps the JSON chunk's *raw text* (with
// its original 0x20 padding) alongside the parsed `json` object, and
// `locateJsonSpan` + `applyEdits` let a caller replace one JSON subtree by
// text-splicing that raw string instead of re-serializing the whole
// document. `writeContainer` then only ever touches the JSON chunk's bytes;
// every other GLB chunk (BIN, and any unrecognized chunk type) is carried
// through byte-verbatim, in its original position.

// `encoding` and `padding` are only populated for GLBv3 containers (GLBv2
// chunks are always plain and carry no alignment padding of their own).
// `padding` is the raw 0..7 byte run after chunkData up to the next 8-byte
// boundary (or trailing bytes after the last chunk); it is retained so
// writeContainer can reproduce an unchanged file byte-for-byte.
export type GlbChunk = { type: number; bytes: Uint8Array; encoding?: number; padding?: Uint8Array };

export type Container =
  | {
      kind: "glb";
      // Container version (GLB header). Absent is treated as 2.
      glbVersion?: 2 | 3;
      chunks: GlbChunk[];
      jsonChunkIndex: number;
      jsonText: string;
      json: any;
      // Implicit buffer-0 data: GLBv2: the first BIN chunk; GLBv3: chunk 1 if
      // it is a plainly-encoded BIN chunk. Use getBufferBytes for the general
      // (buffer.chunk-aware) lookup.
      binaryChunk?: ArrayBuffer;
    }
  | { kind: "gltf"; jsonText: string; json: any };

export type JsonSpan = { start: number; end: number };

export type JsonEdit = { start: number; end: number; replacement: string };

const GLB_MAGIC = 0x46546c67;
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;
export const GLB_CHUNK_ENCODING_PLAIN = 0;

// ---------------------------------------------------------------------------
// parseContainer / writeContainer
// ---------------------------------------------------------------------------

export function parseContainer(input: Uint8Array | string): Container {
  if (typeof input === "string") {
    return { kind: "gltf", jsonText: input, json: JSON.parse(input) };
  }
  if (!isGlbBytes(input)) {
    const jsonText = new TextDecoder().decode(input);
    return { kind: "gltf", jsonText, json: JSON.parse(jsonText) };
  }
  return parseGlbContainer(input);
}

function isGlbBytes(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 12) {
    return false;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return view.getUint32(0, true) === GLB_MAGIC;
}

function readU64(view: DataView, offset: number, what: string): number {
  const value = view.getBigUint64(offset, true);
  if (value >> 63n !== 0n) {
    throw new Error(`GLB ${what} has its most significant bit set.`);
  }
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error(`GLB ${what} exceeds Number.MAX_SAFE_INTEGER and is not supported.`);
  }
  return Number(value);
}

function parseGlbContainer(bytes: Uint8Array): Container {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint32(4, true);
  if (version !== 2 && version !== 3) {
    throw new Error(`Unsupported GLB container version ${version} (expected 2 or 3).`);
  }
  return version === 2 ? parseGlbV2(bytes, view) : parseGlbV3(bytes, view);
}

function parseGlbV3(bytes: Uint8Array, view: DataView): Container {
  if (bytes.byteLength < 16) {
    throw new Error("GLB too short for a version 3 header.");
  }
  const totalLength = readU64(view, 8, "length");
  if (totalLength !== bytes.byteLength) {
    throw new Error("GLB length mismatch.");
  }

  let offset = 16;
  const chunks: GlbChunk[] = [];
  let jsonChunkIndex = -1;
  let jsonText: string | undefined;
  let json: any;

  while (offset < totalLength) {
    if (offset + 16 > totalLength) {
      throw new Error("GLB chunk header out of bounds.");
    }
    const chunkType = view.getUint32(offset, true);
    const encoding = view.getUint32(offset + 4, true);
    const chunkLength = readU64(view, offset + 8, "chunkLength");
    const chunkStart = offset + 16;
    const chunkEnd = chunkStart + chunkLength;
    if (chunkEnd > totalLength) {
      throw new Error("GLB chunk out of bounds.");
    }
    const chunkBytes = bytes.slice(chunkStart, chunkEnd);
    const next = Math.min(Math.ceil(chunkEnd / 8) * 8, totalLength);
    const padding = bytes.slice(chunkEnd, next);
    chunks.push({ type: chunkType, bytes: chunkBytes, encoding, padding });

    if (chunkType === CHUNK_JSON && jsonChunkIndex === -1) {
      if (encoding !== GLB_CHUNK_ENCODING_PLAIN) {
        throw new Error(
          `GLB main JSON chunk has unknown chunk encoding 0x${encoding.toString(16)}; refusing to load.`
        );
      }
      jsonChunkIndex = chunks.length - 1;
      jsonText = new TextDecoder().decode(chunkBytes);
      json = JSON.parse(jsonText);
    }
    offset = next;
  }

  if (jsonChunkIndex === -1 || jsonText === undefined) {
    throw new Error("GLB missing JSON chunk.");
  }

  const implicit = chunks[1];
  const binaryChunk =
    implicit && implicit.type === CHUNK_BIN && implicit.encoding === GLB_CHUNK_ENCODING_PLAIN
      ? (implicit.bytes.buffer as ArrayBuffer)
      : undefined;
  return { kind: "glb", glbVersion: 3, chunks, jsonChunkIndex, jsonText, json, binaryChunk };
}

function parseGlbV2(bytes: Uint8Array, view: DataView): Container {
  const totalLength = view.getUint32(8, true);
  if (totalLength !== bytes.byteLength) {
    throw new Error("GLB length mismatch.");
  }

  let offset = 12;
  const chunks: GlbChunk[] = [];
  let jsonChunkIndex = -1;
  let jsonText: string | undefined;
  let json: any;
  let binaryChunk: ArrayBuffer | undefined;

  while (offset < bytes.byteLength) {
    const chunkLength = view.getUint32(offset, true);
    const chunkType = view.getUint32(offset + 4, true);
    const chunkStart = offset + 8;
    const chunkEnd = chunkStart + chunkLength;
    if (chunkEnd > bytes.byteLength) {
      throw new Error("GLB chunk out of bounds.");
    }

    // Uint8Array#slice always copies into a fresh, exactly-sized
    // ArrayBuffer regardless of the source view's own byteOffset — so
    // chunk.bytes.buffer below is safe to hand out as an owned ArrayBuffer.
    const chunkBytes = bytes.slice(chunkStart, chunkEnd);

    // Every chunk is retained, in order, regardless of type — this is the
    // fix for parseGlb's silent drop of anything that isn't JSON/BIN.
    chunks.push({ type: chunkType, bytes: chunkBytes });

    if (chunkType === CHUNK_JSON && jsonChunkIndex === -1) {
      jsonChunkIndex = chunks.length - 1;
      jsonText = new TextDecoder().decode(chunkBytes);
      json = JSON.parse(jsonText);
    } else if (chunkType === CHUNK_BIN && binaryChunk === undefined) {
      binaryChunk = chunkBytes.buffer;
    }

    offset = chunkEnd;
  }

  if (jsonChunkIndex === -1 || jsonText === undefined) {
    throw new Error("GLB missing JSON chunk.");
  }

  return { kind: "glb", glbVersion: 2, chunks, jsonChunkIndex, jsonText, json, binaryChunk };
}

// Mirrors parseGlb/writeGlb's padding convention in index.ts (JSON padded
// with ASCII space 0x20, BIN with 0x00) — replicated here rather than
// imported so this module has zero coupling to the existing GLB path.
function padTo4(bytes: Uint8Array, padByte: number): Uint8Array {
  const remainder = bytes.length % 4;
  if (remainder === 0) {
    return bytes;
  }
  const padded = new Uint8Array(bytes.length + (4 - remainder));
  padded.set(bytes);
  padded.fill(padByte, bytes.length);
  return padded;
}

export function writeContainer(container: Container): Uint8Array | string {
  if (container.kind === "gltf") {
    return container.jsonText;
  }
  if (container.glbVersion === 3) {
    return writeGlbV3(container);
  }

  const jsonBytes = padTo4(new TextEncoder().encode(container.jsonText), 0x20);
  const chunkBytesList = container.chunks.map((chunk, index) =>
    index === container.jsonChunkIndex ? jsonBytes : chunk.bytes
  );

  let totalLength = 12;
  for (const bytes of chunkBytesList) {
    totalLength += 8 + bytes.length;
  }

  const out = new Uint8Array(totalLength);
  const view = new DataView(out.buffer);
  view.setUint32(0, GLB_MAGIC, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, totalLength, true);

  let offset = 12;
  for (let i = 0; i < chunkBytesList.length; i += 1) {
    const bytes = chunkBytesList[i];
    view.setUint32(offset, bytes.length, true);
    view.setUint32(offset + 4, container.chunks[i].type, true);
    out.set(bytes, offset + 8);
    offset += 8 + bytes.length;
  }

  return out;
}

function writeGlbV3(container: Extract<Container, { kind: "glb" }>): Uint8Array {
  const jsonBytes = new TextEncoder().encode(container.jsonText);
  const last = container.chunks.length - 1;
  const parts = container.chunks.map((chunk, index) => {
    const isJson = index === container.jsonChunkIndex;
    const bytes = isJson ? jsonBytes : chunk.bytes;
    const needed = index === last ? 0 : (8 - (bytes.length % 8)) % 8;
    let padding: Uint8Array;
    if (
      chunk.padding &&
      (!isJson || bytes.length === chunk.bytes.length) &&
      (index === last || chunk.padding.length === needed)
    ) {
      // Unchanged chunk (or JSON chunk of unchanged length): reproduce the
      // original padding bytes exactly.
      padding = chunk.padding;
    } else {
      padding = new Uint8Array(needed);
    }
    return { bytes, padding, type: chunk.type, encoding: chunk.encoding ?? GLB_CHUNK_ENCODING_PLAIN };
  });

  let totalLength = 16;
  for (const p of parts) {
    totalLength += 16 + p.bytes.length + p.padding.length;
  }

  const out = new Uint8Array(totalLength);
  const view = new DataView(out.buffer);
  view.setUint32(0, GLB_MAGIC, true);
  view.setUint32(4, 3, true);
  view.setBigUint64(8, BigInt(totalLength), true);

  let offset = 16;
  for (const p of parts) {
    view.setUint32(offset, p.type, true);
    view.setUint32(offset + 4, p.encoding, true);
    view.setBigUint64(offset + 8, BigInt(p.bytes.length), true);
    out.set(p.bytes, offset + 16);
    out.set(p.padding, offset + 16 + p.bytes.length);
    offset += 16 + p.bytes.length + p.padding.length;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Chunk / buffer data access (buffer.chunk + implicit buffer-0 rule)
// ---------------------------------------------------------------------------

/** Bytes of chunk `index`; throws if absent or if its chunkEncoding is unknown. */
export function getChunkBytes(container: Container, index: number): Uint8Array {
  if (container.kind !== "glb") {
    throw new Error("Not a GLB container: there are no chunks.");
  }
  const chunk = container.chunks[index];
  if (!chunk) {
    throw new Error(`GLB has no chunk ${index}.`);
  }
  const encoding = chunk.encoding ?? GLB_CHUNK_ENCODING_PLAIN;
  if (encoding !== GLB_CHUNK_ENCODING_PLAIN) {
    throw new Error(`GLB chunk ${index} has unknown chunk encoding 0x${encoding.toString(16)}; refusing to load.`);
  }
  return chunk.bytes;
}

/** The GLB chunk index providing buffer `bufferIndex`'s data, or undefined when the buffer is URI-backed / has no GLB data source. */
export function bufferChunkIndex(json: any, bufferIndex: number): number | undefined {
  const buffer = json?.buffers?.[bufferIndex];
  if (!buffer || typeof buffer !== "object") {
    return undefined;
  }
  if (typeof buffer.chunk === "number") {
    return buffer.chunk;
  }
  if (bufferIndex === 0 && buffer.uri === undefined) {
    return 1;
  }
  return undefined;
}

/**
 * Bytes for buffer `bufferIndex` from the GLB (honoring `buffer.chunk` and
 * the implicit buffer-0 => chunk 1 rule), trimmed to `byteLength`. Returns
 * undefined for URI-backed buffers; throws for a missing chunk, an implicit
 * chunk that is not BIN, or a chunk with unknown encoding.
 */
export function getBufferBytes(container: Container, bufferIndex: number): Uint8Array | undefined {
  if (container.kind !== "glb") {
    return undefined;
  }
  const chunkIndex = bufferChunkIndex(container.json, bufferIndex);
  if (chunkIndex === undefined) {
    return undefined;
  }
  const buffer = container.json.buffers[bufferIndex];
  const explicit = typeof buffer.chunk === "number";
  const chunk = container.chunks[chunkIndex];
  if (!chunk) {
    throw new Error(`buffers[${bufferIndex}] references missing GLB chunk ${chunkIndex}.`);
  }
  if (!explicit && chunk.type !== CHUNK_BIN) {
    throw new Error("buffers[0] implicitly references chunk 1, which is not a BIN chunk.");
  }
  const bytes = getChunkBytes(container, chunkIndex);
  if (typeof buffer.byteLength === "number") {
    if (buffer.byteLength > bytes.length) {
      throw new Error(
        `buffers[${bufferIndex}].byteLength (${buffer.byteLength}) exceeds chunk ${chunkIndex} length (${bytes.length}).`
      );
    }
    return bytes.subarray(0, buffer.byteLength);
  }
  return bytes;
}

// ---------------------------------------------------------------------------
// locateJsonSpan: single-pass, string-aware JSON path scanner
// ---------------------------------------------------------------------------
//
// Rather than a generic "parse everything and remember every path", this
// walks the text guided by the target path: at each step it expects the
// container kind the next path segment implies (object for a string key,
// array for a numeric index), scans that container's entries structurally
// (string literal in key position, followed by ':', for objects; comma-
// separated elements for arrays), and skips every entry it isn't looking
// for via a string/bracket-aware balanced skip. Because "is this a key"
// is decided purely by position (right after '{' or ',', followed by a
// ':') rather than by searching the text for the target key's spelling,
// occurrences of the same text inside string *values* anywhere in the
// document can never be mistaken for a match.
export function locateJsonSpan(text: string, path: (string | number)[]): JsonSpan | undefined {
  let pos = skipWhitespace(text, 0);
  for (const segment of path) {
    if (pos >= text.length) {
      return undefined;
    }
    if (typeof segment === "string") {
      if (text[pos] !== "{") {
        return undefined;
      }
      const found = findObjectKey(text, pos, segment);
      if (found === undefined) {
        return undefined;
      }
      pos = found;
    } else {
      if (text[pos] !== "[") {
        return undefined;
      }
      const found = findArrayIndex(text, pos, segment);
      if (found === undefined) {
        return undefined;
      }
      pos = found;
    }
  }
  const start = pos;
  const end = skipValue(text, pos);
  return { start, end };
}

function skipWhitespace(text: string, i: number): number {
  let j = i;
  while (j < text.length) {
    const ch = text[j];
    if (ch !== " " && ch !== "\t" && ch !== "\n" && ch !== "\r") {
      break;
    }
    j += 1;
  }
  return j;
}

// Assumes text[i] === '"'. Explicit in-string state: a backslash always
// introduces a two-character escape (\", \\, \/, \b, \f, \n, \r, \t, or the
// leading "\u" of a \uXXXX sequence whose four hex digits are never
// special characters themselves), so advancing by exactly 2 on every
// backslash correctly threads runs of escaped backslashes/quotes without
// ever mistaking an escaped quote for the terminator.
function parseString(text: string, i: number): number {
  let j = i + 1;
  while (j < text.length) {
    const ch = text[j];
    if (ch === "\\") {
      j += 2;
      continue;
    }
    if (ch === '"') {
      return j + 1;
    }
    j += 1;
  }
  throw new Error(`Unterminated JSON string starting at ${i}`);
}

// Assumes text[i] is '{' or '['. String-aware balanced-bracket skip: depth
// counts any '{'/'[' as +1 and '}'/']' as -1, but strings are consumed
// whole via parseString first so brackets inside string values never
// perturb the count. Returns the index just past the matching close.
function skipBalanced(text: string, i: number): number {
  let depth = 0;
  let j = i;
  while (j < text.length) {
    const ch = text[j];
    if (ch === '"') {
      j = parseString(text, j);
      continue;
    }
    if (ch === "{" || ch === "[") {
      depth += 1;
      j += 1;
      continue;
    }
    if (ch === "}" || ch === "]") {
      depth -= 1;
      j += 1;
      if (depth === 0) {
        return j;
      }
      continue;
    }
    j += 1;
  }
  throw new Error(`Unbalanced JSON starting at ${i}`);
}

const PRIMITIVE_DELIMITERS = new Set([",", "}", "]", " ", "\t", "\n", "\r"]);

// Returns the index just past the JSON value starting at i (string,
// object, array, or bare literal — number/true/false/null).
function skipValue(text: string, i: number): number {
  const ch = text[i];
  if (ch === '"') {
    return parseString(text, i);
  }
  if (ch === "{" || ch === "[") {
    return skipBalanced(text, i);
  }
  let j = i;
  while (j < text.length && !PRIMITIVE_DELIMITERS.has(text[j])) {
    j += 1;
  }
  return j;
}

// Assumes text[i] === '{'. Scans entries in key position only (string
// literal immediately followed, after whitespace, by ':') — never treats
// text appearing inside a string *value* as a key. Returns the index of
// the start of targetKey's value (post-whitespace), or undefined if the
// object closes without a match.
function findObjectKey(text: string, i: number, targetKey: string): number | undefined {
  let pos = skipWhitespace(text, i + 1);
  if (text[pos] === "}") {
    return undefined;
  }
  for (;;) {
    if (text[pos] !== '"') {
      throw new Error(`Expected JSON object key at ${pos}`);
    }
    const keyEnd = parseString(text, pos);
    const key = JSON.parse(text.slice(pos, keyEnd)) as string;
    pos = skipWhitespace(text, keyEnd);
    if (text[pos] !== ":") {
      throw new Error(`Expected ':' after JSON object key at ${pos}`);
    }
    pos = skipWhitespace(text, pos + 1);
    if (key === targetKey) {
      return pos;
    }
    pos = skipWhitespace(text, skipValue(text, pos));
    if (text[pos] === ",") {
      pos = skipWhitespace(text, pos + 1);
      continue;
    }
    if (text[pos] === "}") {
      return undefined;
    }
    throw new Error(`Expected ',' or '}' at ${pos}`);
  }
}

// Assumes text[i] === '['. Returns the index of the start of the element
// at targetIndex (post-whitespace), or undefined if the array closes first.
function findArrayIndex(text: string, i: number, targetIndex: number): number | undefined {
  let pos = skipWhitespace(text, i + 1);
  if (text[pos] === "]") {
    return undefined;
  }
  let index = 0;
  for (;;) {
    if (index === targetIndex) {
      return pos;
    }
    pos = skipWhitespace(text, skipValue(text, pos));
    if (text[pos] === ",") {
      index += 1;
      pos = skipWhitespace(text, pos + 1);
      continue;
    }
    if (text[pos] === "]") {
      return undefined;
    }
    throw new Error(`Expected ',' or ']' at ${pos}`);
  }
}

// ---------------------------------------------------------------------------
// applyEdits
// ---------------------------------------------------------------------------

// Applies edits in descending-start order so earlier spans' offsets stay
// valid as later (higher-offset) edits are applied first.
export function applyEdits(text: string, edits: JsonEdit[]): string {
  const sorted = [...edits].sort((a, b) => b.start - a.start);
  let result = text;
  for (const edit of sorted) {
    result = result.slice(0, edit.start) + edit.replacement + result.slice(edit.end);
  }
  return result;
}

// ---------------------------------------------------------------------------
// spliceGraph
// ---------------------------------------------------------------------------

export type SpliceReport = {
  mode: "splice" | "reserialize";
  spanBytesBefore: number;
  spanBytesAfter: number;
};

export type SpliceResult = { container: Container; report: SpliceReport };

// JSON.stringify writes -0 as "0". A graph literal -0 is not 0 (atan2, 1/x,
// signed min/max), so it is written as "-0", which is valid JSON and parses
// back to -0. (JSON.rawJSON would do, but not every target has it.)
function stringifyKeepingNegativeZero(value: unknown): string {
  let found = false;
  let mark = "-0";
  const plain = JSON.stringify(value, (_key, v) => {
    found ||= Object.is(v, -0);
    return v;
  });
  if (!found) {
    return plain;
  }
  while (plain.includes(mark)) {
    mark = `#${mark}#`;
  }
  return JSON.stringify(value, (_key, v) => (Object.is(v, -0) ? mark : v)).split(JSON.stringify(mark)).join("-0");
}

// Splices a single graph element (extensions.KHR_interactivity.graphs[N])
// into the container, preserving every byte outside that element's span —
// including sibling keys like the "graph" selector and any other graphs,
// which survive purely because the edit targets one array *element*, not
// the whole KHR_interactivity object. Falls back to a full parsed-json
// mutation + JSON.stringify (byte-preservation not possible) when the
// extension/graph slot doesn't already exist in the text, or if the
// scanner unexpectedly throws.
export function spliceGraph(container: Container, graphIndex: number, newGraphJson: unknown): SpliceResult {
  const path: (string | number)[] = ["extensions", "KHR_interactivity", "graphs", graphIndex];
  const span = locateJsonSpanSafe(container.jsonText, path);

  if (span) {
    const replacement = stringifyKeepingNegativeZero(newGraphJson);
    const edits: JsonEdit[] = [{ start: span.start, end: span.end, replacement }];
    const missing = missingExtensionsUsed(container.json, newGraphJson);
    if (missing.length > 0) {
      const euEdit = buildExtensionsUsedAppendEdit(container.jsonText, missing);
      if (euEdit) {
        edits.push(euEdit);
      }
    }
    const newJsonText = applyEdits(container.jsonText, edits);
    const newJson = JSON.parse(newJsonText);
    return {
      container: rebuildContainerWithJsonText(container, newJsonText, newJson),
      report: { mode: "splice", spanBytesBefore: span.end - span.start, spanBytesAfter: replacement.length }
    };
  }

  const json = deepCloneJson(container.json);
  ensureGraphSlot(json, graphIndex, newGraphJson);
  const newJsonText = stringifyKeepingNegativeZero(json);
  return {
    container: rebuildContainerWithJsonText(container, newJsonText, json),
    report: { mode: "reserialize", spanBytesBefore: 0, spanBytesAfter: newJsonText.length }
  };
}

function locateJsonSpanSafe(text: string, path: (string | number)[]): JsonSpan | undefined {
  try {
    return locateJsonSpan(text, path);
  } catch {
    return undefined;
  }
}

// Extensions a graph needs listed in `extensionsUsed`: KHR_interactivity plus
// every `extension` named by one of its declarations (e.g. the
// KHR_node_selectability / KHR_node_hoverability event ops).
export function extensionsNeededByGraph(graphJson: unknown): string[] {
  const out = ["KHR_interactivity"];
  const decls = (graphJson as { declarations?: unknown } | null | undefined)?.declarations;
  if (Array.isArray(decls)) {
    for (const d of decls) {
      const ext = (d as { extension?: unknown } | null)?.extension;
      if (typeof ext === "string" && ext !== "" && !out.includes(ext)) {
        out.push(ext);
      }
    }
  }
  return out;
}

function missingExtensionsUsed(json: any, graphJson: unknown): string[] {
  const used: unknown[] = Array.isArray(json?.extensionsUsed) ? json.extensionsUsed : [];
  return extensionsNeededByGraph(graphJson).filter((e) => !used.includes(e));
}

function buildExtensionsUsedAppendEdit(text: string, names: string[]): JsonEdit | null {
  const items = names.map((n) => JSON.stringify(n)).join(",");
  const arraySpan = locateJsonSpanSafe(text, ["extensionsUsed"]);
  if (arraySpan) {
    const arrText = text.slice(arraySpan.start, arraySpan.end);
    if (/^\[\s*\]$/.test(arrText)) {
      return { start: arraySpan.start + 1, end: arraySpan.start + 1, replacement: items };
    }
    return { start: arraySpan.end - 1, end: arraySpan.end - 1, replacement: "," + items };
  }

  const rootSpan = locateJsonSpanSafe(text, []);
  if (!rootSpan) {
    return null;
  }
  const rootText = text.slice(rootSpan.start, rootSpan.end);
  if (/^\{\s*\}$/.test(rootText)) {
    return { start: rootSpan.start + 1, end: rootSpan.start + 1, replacement: `"extensionsUsed":[${items}]` };
  }
  return { start: rootSpan.end - 1, end: rootSpan.end - 1, replacement: `,"extensionsUsed":[${items}]` };
}

function deepCloneJson(json: any): any {
  return JSON.parse(stringifyKeepingNegativeZero(json));
}

function ensureGraphSlot(json: any, graphIndex: number, newGraphJson: unknown): void {
  json.extensions = json.extensions ?? {};
  const ext = json.extensions;
  ext.KHR_interactivity = ext.KHR_interactivity ?? {};
  const khr = ext.KHR_interactivity;
  khr.graphs = Array.isArray(khr.graphs) ? khr.graphs : [];
  khr.graphs[graphIndex] = newGraphJson;
  if (typeof khr.graph !== "number") {
    khr.graph = graphIndex;
  }
  json.extensionsUsed = Array.isArray(json.extensionsUsed) ? json.extensionsUsed : [];
  for (const e of extensionsNeededByGraph(newGraphJson)) {
    if (!json.extensionsUsed.includes(e)) {
      json.extensionsUsed.push(e);
    }
  }
}

function rebuildContainerWithJsonText(container: Container, jsonText: string, json: any): Container {
  if (container.kind === "gltf") {
    return { kind: "gltf", jsonText, json };
  }
  const chunks = container.chunks.map((chunk, index) =>
    index === container.jsonChunkIndex ? { ...chunk, bytes: new TextEncoder().encode(jsonText) } : chunk
  );
  return {
    kind: "glb",
    glbVersion: container.glbVersion,
    chunks,
    jsonChunkIndex: container.jsonChunkIndex,
    jsonText,
    json,
    binaryChunk: container.binaryChunk
  };
}
