// Memoization of the PURE string work of the pointer read/write path.
//
// A `pointer/set` re-derives, on every activation, facts that depend only on
// the text of the resolved pointer: its token list, its Object Model shape,
// whether it is read-only, which glTF 2.1 core pointer it is, which prefixes
// must exist. For a graph that writes the same few pointers every tick this
// string work was the largest single cost of the interpreter (and of the
// compiled engine, which shares the kernel half of it). See
// docs/design/pointer-string-memo.md.
//
// THE RULE: only functions whose result is determined by the key string alone
// may be memoized here. Nothing that reads the glTF JSON, an Object Model
// registry, a variable, the scheduler or any other mutable state may be
// cached -- those checks keep running on every call, in their original order,
// so no invalidation is ever needed and none exists. A cached value is shared
// by every runtime in the process, which is sound only because of that rule.
//
// Cached values are immutable: primitives, or frozen arrays / objects (a
// caller that tried to mutate one would throw in strict mode instead of
// corrupting later calls).
//
// Memory: resolved pointers can carry run-time indices
// (`/nodes/[i]/translation`), so the key set is not bounded by the graph.
// Each memo holds at most `limit` entries and is emptied when a miss would
// exceed that; correctness never depends on a hit.

export const POINTER_MEMO_LIMIT = 4096;

export type StringMemo<T> = ((key: string) => T) & {
  /** Drops every cached entry of this memo. */
  clear(): void;
  /** Number of entries currently cached. */
  readonly size: number;
};

const ALL_MEMOS: Array<StringMemo<unknown>> = [];

// `compute` must be a pure function of `key` and must never return
// `undefined` (use `null`); its result must be immutable.
export function memoizeByString<T>(compute: (key: string) => T, limit: number = POINTER_MEMO_LIMIT): StringMemo<T> {
  const cache = new Map<string, T>();
  const memo = ((key: string): T => {
    const hit = cache.get(key);
    if (hit !== undefined) {
      return hit;
    }
    const value = compute(key);
    if (cache.size >= limit) {
      cache.clear();
    }
    cache.set(key, value);
    return value;
  }) as StringMemo<T>;
  memo.clear = () => cache.clear();
  Object.defineProperty(memo, "size", { get: () => cache.size });
  ALL_MEMOS.push(memo as StringMemo<unknown>);
  return memo;
}

// Empties every pointer-string memo of the process. Never needed for
// correctness (see THE RULE above); exists for tests and for hosts that want
// to release the memory.
export function clearPointerMemos(): void {
  for (const memo of ALL_MEMOS) {
    memo.clear();
  }
}

// Total number of cached entries across all pointer-string memos (tests,
// diagnostics).
export function pointerMemoSize(): number {
  let total = 0;
  for (const memo of ALL_MEMOS) {
    total += memo.size;
  }
  return total;
}

function decodeToken(token: string): string {
  return token.replace(/~1/g, "/").replace(/~0/g, "~");
}

// `pointer.split("/").filter(Boolean)`: the non-empty raw (still JSON-pointer
// escaped) segments. Frozen, shared.
export const pointerTokens: StringMemo<readonly string[]> = memoizeByString(
  (pointer: string): readonly string[] => Object.freeze(pointer.split("/").filter(Boolean))
);

// The same segments with `~1` -> `/` and `~0` -> `~` decoded (in that order,
// as every pointer walker of this repo does). Frozen, shared.
export const decodedPointerTokens: StringMemo<readonly string[]> = memoizeByString(
  (pointer: string): readonly string[] => Object.freeze(pointer.split("/").filter(Boolean).map(decodeToken))
);
