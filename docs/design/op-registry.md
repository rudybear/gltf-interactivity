# Op registry design (@gltfi/kernel/src/registry.ts)

The registry is the single machine-readable description of every KHR_interactivity operation.
Consumers: IR validation (`@gltfi/ir`), overload resolution in both transpiler directions,
emit/parse socket naming, and the graph validator (`@gltfi/verify`). The interpreter may
assert against it but keeps its own dispatch.

**The KHR_interactivity specification is authoritative** (`Specification.adoc`,
KhronosGroup/glTF @895b1e2). The registry is pinned to it by
`packages/kernel/test/spec-conformance.test.ts`, which holds a table of every operation's
overload signatures, configuration, flow sockets and dynamic-socket kind transcribed from the
spec tables (with spec line numbers), so any drift fails `pnpm test`. The three operations that
the spec does not define itself come from other extensions and carry `extension` (below).

## Schema

```ts
type TypeSig = "bool"|"int"|"float"|"float2"|"float3"|"float4"|"float2x2"|"float3x3"|"float4x4"|"ref"|"custom";
// Generic placeholders used in overload rows:
// These mirror the spec's own placeholders (Specification.adoc L418):
//   N  = float | float2 | float3 | float4                                    (spec `floatN`)
//   M  = float2x2 | float3x3 | float4x4                                      (spec `floatNxN`)
//   F  = N | M                                                               (spec "`floatN` or `floatNxN`")
//   T  = any value type (incl. ref/custom)
// All generic sockets of one node must resolve to the SAME concrete type.

interface OpSpec {
  op: string;                            // e.g. "math/add"
  category: "math"|"type"|"ref"|"flow"|"variable"|"pointer"|"animation"|"event"|"debug";
  overloads: Array<{                     // one row per distinct signature
    inputs:  Array<{ name: string; type: TypeSig | Generic }>;
    outputs: Array<{ name: string; type: TypeSig | Generic }>;
  }>;
  // Sockets whose existence/names derive from configuration (switch cases, variable ids,
  // pointer template params, event payload, waitAll count, log message params):
  configSockets?: "switchCases"|"variableSet"|"pointerTemplate"|"eventPayload"|"waitAllFlows"|"logMessage";
  config?: Array<{ name: string; type: "bool"|"int"|"int[]"|"string";
                   required: boolean;    // ops with NO default config (variable/*, pointer/*,
                                         // event/send, event/receive): invalid config ⇒ graph rejected;
                                         // otherwise invalid config ⇒ fall back to default
                   default?: unknown }>;
  inputFlows?: string[];                 // e.g. ["in","reset"], ["in","cancel"]; waitAll: dynamic "0".."N-1"+["reset"]
  outputFlows?: string[];                // e.g. ["out"], ["out","err","done"], switch: dynamic cases+["default"]
  schedule?: Record<string, "once"|"perIteration"|"perCheck">;  // non-default input eval schedules
                                         // (flow/for: startIndex once, endIndex perIteration;
                                         //  flow/while: condition perCheck)
  purity: "pureClosed"                   // output depends only on inputs (CSE-safe globally)
        | "readsState"                   // reads variables/pointers/node state (site-local CSE only)
        | "volatile"                     // math/random (never merge across sites)
        | "flow";                        // has flow sockets (not a value op)
  stateKind?: "doN"|"multiGate"|"waitAll"|"throttle"|"for"|"delay";
  extension?: string;                    // set ONLY on ops defined by another extension, not by
                                         // KHR_interactivity: KHR_node_selectability (event/onSelect),
                                         // KHR_node_hoverability (event/onHoverIn, event/onHoverOut)
}
```

## Catalog (from Specification.adoc; 135 core op names + 3 extension events)

Counts per category and required op names. Signatures are transcribed from the spec tables
(see the test above for the exact, machine-checked list); on any doubt the spec wins.

- **math constants (5)**: E, Pi, Tau, Inf, NaN — `() → float value`.
- **math float arith (19, component-wise on F, NaN-propagating)**: abs, sign, trunc, floor,
  ceil, round, fract, neg, add, sub, mul, div, rem, min, max, clamp, saturate, mix
  (socket names a/b/c; `c` has the SAME type as a and b, component-wise, spec L803),
  smoothStep (**floatN only**, L816). abs/sign/neg/add/sub/mul/div/rem/min/max/clamp also
  have **int overloads**; int div truncates toward zero, div/rem by 0 → 0, wrap on overflow.
- **math comparison (5)**: eq (bool/int/F incl. matrices, per-component AND → bool),
  lt/le/gt/ge (scalar float AND scalar int overloads only) → bool. NaN ⇒ false.
- **math special (5)**: isNaN, isInf (**scalar float**→bool, L923-L952); select (bool condition, T a, T b → T);
  switch (config int[] cases; int selection + T per-case + T default → T);
  random (() → float, **volatile**).
- **math trig (9)**: rad, deg, sin, cos, tan, asin, acos, atan (**N→N** component-wise, no
  matrices), atan2 (a,b).
- **math hyperbolic (6)**: sinh, cosh, tanh, asinh, acosh, atanh (N→N).
- **math exp (7)**: pow (a,b), exp, log, log2, log10, sqrt, cbrt (N→N).
- **math vector (8)**: length (N→float), normalize (N→N + bool isValid), dot (N,N→float)
  (N includes scalar `float`), cross (float3), rotate2D (float2,float→float2),
  rotate3D (float3,float4→float3), transform (exactly three overloads, vector `a` first and
  matrix `b` second: float2·float2x2, float3·float3x3, float4·float4x4, L1652-L1683),
  slerp (float2 and float3 only, L1684; float4 quaternions use quatSlerp).
- **math matrix (6)**: transpose (M→M), determinant (M→float), inverse (M→M + bool isValid),
  matMul (M,M→M), matCompose (float3 translation, float4 rotation, float3 scale → float4x4),
  matDecompose (float4x4 → translation/rotation/scale, **no isValid**, L1884).
- **math quaternion (9)**: quatConjugate, quatMul, quatAngleBetween (→float),
  quatFromAxisAngle (float3,float→float4), quatToAxisAngle (float4→axis float3 + angle float),
  quatFromDirections (float3,float3→float4), quatFromUpForward, quatFromAngles, quatSlerp.
- **math int bitwise (9)**: not/and/or/xor (int overloads shared with bool overloads),
  asr (a,b), lsl (a,b), clz, ctz, popcnt. **ctz(0) = 32; popcnt counts over the 32-bit
  two's-complement pattern (unsigned loop)** — spec-tested edge cases.
- **math bool (5)**: eq, not, and, or, xor (bool overloads).
- **math swizzle (12)**: combine2/3/4, combine2x2/3x3/4x4 (scalars/columns → vector/matrix),
  extract2/3/4, extract2x2/3x3/4x4 (vector/matrix → scalar outputs "0","1",…).
- **math color (2)**: rgbToOkLCh, rgbFromOkLCh — scalar sockets r/g/b ↔ l/c/h (NOT float3).
- **ref (1)**: ref/eq (ref,ref→bool).
- **type (6)**: boolToInt, boolToFloat, intToBool, intToFloat, floatToBool
  (false iff NaN or ±0), floatToInt (0 for NaN/±Inf, else truncate + wrap to int32 = `a|0`).
- **flow (11)**: sequence (dynamic ordered out sockets, UTF-16 sort), branch (condition;
  true/false), switch (config cases; selection), while (condition perCheck; loopBody/completed),
  for (config initialIndex; startIndex once/endIndex perIteration; loopBody/completed;
  out value int index; stateKind for), doN (in/reset; int n; out; int currentCount),
  multiGate (config isRandom,isLoop; in/reset; dynamic outs; int lastIndex),
  waitAll (config int inputFlows ≤64; flows "0".."N-1"+reset; out/completed; int remainingInputs),
  throttle (in/reset; float duration; out/err; float lastRemainingTime),
  setDelay (in/cancel; float duration; out/err/done; ref lastDelay; stateKind delay),
  cancelDelay (in; ref delay; out).
- **variable (3)**: get (config int variable; → T value), set (config int[] variables;
  one input socket per variable named by decimal index; in/out),
  interpolate (config int variable, bool useSlerp; T value, float duration, float2 p1/p2;
  in/out/err/done; T must not be bool/int; useSlerp only float4).
- **pointer (3)**: get (config string pointer, int type; template params int `[seg]` /
  ref `{seg}` as input sockets; → T value, bool isValid), set (+ T value input; in/out/err),
  interpolate (+ float duration, float2 p1/p2; in/out/err/done; T not bool/int).
- **animation (3)**: start (ref animation, float startTime/endTime/speed; in/out/err/done),
  stop (ref animation; in/out/err), stopAt (ref animation, float stopTime; in/out/err/done).
- **event (5)**: onStart (out; ref event), onTick (out; float timeSinceStart,
  float timeSinceLastTick, ref event), receive (config int event; out; ref event + the `<custom>` payload sockets),
  send (config int event; in/out; the `<custom>` payload input sockets), stopPropagation (in; bool stopImmediate,
  ref event; out).
- **debug (1)**: log (config int severity, string message with `{param}` placeholders → typed
  input sockets; in/out).
  The `<custom>` payload sockets are NOT in the registry rows (`configSockets: "eventPayload"`):
  their ids and types come only from the custom event declaration
  `events[configuration.event].values` (spec L4548-L4635, L5046-L5088). Names such as
  `expectedDuration` (Khronos test corpus `test/onStart`) or
  `boolParameter`/`intParameter`/`floatParameter` are ordinary declared values.
- **extension events (3)** (`extension` set): event/onSelect (KHR_node_selectability; config
  int nodeIndex; out; ref selectedNode, int controllerIndex, float3 selectionPoint,
  float3 selectionRayOrigin, ref event; README L89-L98), event/onHoverIn /
  event/onHoverOut (KHR_node_hoverability; config int nodeIndex; out; ref hoveredNode,
  int controllerIndex, ref event).

> `packages/kernel/src/registry.ts` is the implementation of record (138 ops), pinned to the
> spec by the test above. Interpreter-only dispatch cases exempted from the cross-check:
> viewer pointer events (onPointerDown/Up/Move, onHover) and vestigial fixed-size matrix
> cases (matMul2x2 etc.) unreachable from real graphs.

## Validation script

`packages/kernel/scripts/check-registry.mjs` (dev-only): cross-check that every `case "x/y":`
string in the interpreter's two dispatch switches has a registry entry and vice versa
(viewer-only pointer events exempted via allowlist). Run in CI alongside unit tests.
