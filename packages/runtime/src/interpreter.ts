
import type { Scheduler, SchedulerEffects, Value, ValueType } from "@gltfi/kernel";
export type { Value, ValueType };
import {
  getOpSpec,
  applyAnimationAt as kernelApplyAnimationAt,
  applyBinary,
  applyUnary,
  assetCapabilityVersion,
  boolValue,
  broadcast,
  cloneValue,
  crossVec3,
  createScheduler,
  defaultValue,
  floatValue,
  getAnimationTimeRange as kernelGetAnimationTimeRange,
  intValue,
  isFiniteValue,
  mat2Determinant,
  mat2Invert,
  mat2Mul,
  mat3Determinant,
  mat3Invert,
  mat3Mul,
  mat4Compose,
  mat4Decompose,
  mat4Determinant,
  mat4Identity,
  mat4Invert,
  mat4Mul,
  mat4Transpose,
  normalizeVec3,
  parseScalar,
  pointerTemplateParams,
  decodedPointerTokens,
  resolveCore21Pointer,
  quatAngleBetween,
  quatFromAxisAngle,
  quatFromDirections,
  quatFromUpForward,
  quatMul,
  quatNormalize,
  quatSlerp,
  quatToAxisAngle,
  resolvePointerTemplate,
  rotate2D,
  toValue,
  transformVec,
  valueToNumberArray,
  vectorSlerp,
  bufferViewsOf,
  canWritePointer,
  gateObjectModelGet,
  resolveOmRef,
  toObjectModelRegistry,
  type ObjectModelExtensions,
  type ObjectModelRegistry,
  readActiveCameraPointer,
  type ActiveCamera,
  type ActiveCameraProjection,
  doNAdvance,
  isReadOnlyPointer,
  isSupportedDeclaration,
  isValidInterpolation,
  normalizeConfiguration,
  multiGateAdvance,
  throttleAdvance,
  waitAllAdvance,
  assertValidExtension,
  assertValidGraph,
  markGraphValidated
} from "@gltfi/kernel";
export { InteractivityValidationError, isInteractivityValidationError, validateExtension, validateGraphObject } from "@gltfi/kernel";
export type { ExtensionValidation, GraphValidation, ValidationDiagnostic, ValidationOutcome } from "@gltfi/kernel";

export type NodeRef = { node: number; socket: string };

export type NodeValue =
  | { type: number; value: Array<number | boolean | string> }
  | NodeRef;

export type GraphNode = {
  declaration: number;
  configuration?: Record<string, { value: Array<number | boolean | string> }>;
  values?: Record<string, NodeValue>;
  flows?: Record<string, NodeRef>;
};

export type Graph = {
  types: Array<{ signature: ValueType }>;
  variables: Array<{ id: string; type: number; value: Array<number | boolean | string> }>;
  events: Array<{ id: string; values: Record<string, { type: number; value: Array<number | boolean | string> }> }>;
  declarations: Array<GraphDeclaration>;
  nodes: GraphNode[];
};

export type GraphDeclaration = {
  op: string;
  extension?: string;
  outputValueSockets?: Record<string, { type: number }>;
  // Set by normalizeGraph on declarations the runtime does not implement
  // (unknown op, or a known op name under a different/unsupported extension):
  // `op` is then "" (so every op switch falls through to the no-op default)
  // and this holds the original op name.
  unsupportedOp?: string;
};

// The scheduler's continuation type: a thunk closing over executeFlow and
// the target node/socket (and, for delays, the owning node's bookkeeping —
// see flow/setDelay below). Kept as a plain closure rather than a NodeRef so
// the kernel scheduler never needs to know what a "node" or "socket" is.
export type FlowCont = () => void;

export type RuntimeGraph = {
  graph: Graph;
  variables: Value[];
  nodeStates: Map<number, NodeState>;
  nodeOutputs: Map<number, Map<string, Value>>;
  eventPayloads: Map<number, EventPayload>;
  pointerX: number;
  pointerY: number;
  activeCameraPosition: [number, number, number] | null;
  activeCameraRotation: [number, number, number, number] | null;
  // Projection half of the host-fed active camera (see kernel active-camera.ts).
  activeCameraProjection: ActiveCameraProjection | null;
  hoveredNodeIndex: number;
  hoverPoint: [number, number, number];
  selectedNodeIndex: number;
  selectionPoint: [number, number, number];
  selectionRayOrigin: [number, number, number];
  // Owns current time, the delay/variable-interp/pointer-interp/animation
  // tables and the phase ordering that advances them (see @gltfi/kernel's
  // scheduler.ts). Op implementations below delegate to it instead of
  // touching tables of their own.
  scheduler: Scheduler<FlowCont>;
  // Reverse index (delay id -> owning node id) so flow/cancelDelay can
  // cancel a delay created by an arbitrary other node and keep that node's
  // NodeState.delayIds in sync. Purely interpreter/graph-model bookkeeping;
  // the scheduler itself has no notion of "owning node".
  delayOwners: Map<number, number>;
  animationRuntimes: Map<number, { playhead: number; virtualPlayhead: number }>;
  gltf: any;
  // Binary buffer chunk (GLB BIN) when available; animation sampler decoding
  // degrades gracefully when it is null (see readAccessorElements).
  glbBin: DataView | null;
  // Resolved data of every glTF `buffers[i]` (see kernel buffers.ts); null
  // when the host only supplied the GLB BIN chunk.
  buffers: Array<DataView | null> | null;
  // Extension Object Model templates of THIS runtime instance (see
  // @gltfi/kernel ObjectModelRegistry); consulted after the built-in table.
  objectModelExtensions: ObjectModelRegistry;
  eventReceivers: Map<number, number[]>;
  // Static graph mode only (createRuntime option `staticGraph`): the
  // event/onTick node indices, ascending. Undefined in the default mode, where
  // every tick looks at all nodes. Rebuilt by notifyGraphChanged.
  onTickNodes?: number[];
  randomState: number;
  stoppedEvents: Set<string>;
  // Event refs ("event:onSelect", ...) whose bubbling to ancestor chain levels
  // was cancelled by an executed event/stopPropagation (spec L4504-L4547).
  propagationStopped: Set<string>;
  trace?: number[];
  onPointerSet?: (pointer: string, value: number[] | boolean[] | number | boolean) => void;
  onDirty?: () => void;
  // Cross-asset event bus hook (see event-bus.ts in this package): called
  // after a graph's own receivers ran for an event/send. Unset => no effect.
  onEventSent?: (eventIndex: number, payload: EventPayload) => void;
};

export type NodeState = {
  doNCount?: number;
  forIndex?: number;
  throttleTime?: number;
  throttleRemaining?: number;
  remainingInputs?: number;
  waitAllSeen?: Set<string>;
  waitAllActivated?: boolean[];
  multiGateLastIndex?: number;
  multiGateUsed?: boolean[];
  lastDelayIndex?: number;
  lastDelayRef?: string;
  delayIds?: number[];
};

export type EventPayload = {
  boolParameter?: boolean;
  intParameter?: number;
  floatParameter?: number;
  expectedDuration?: number;
  // Generic payload: every value socket DECLARED by the custom event
  // definition (graph.events[i].values, spec L4548-L4635, L5046-L5088), by
  // socket id. This is the source of truth. The four fields above are derived
  // convenience (see withLegacyFields): present only when the event declares a
  // socket of that name; they are what the conformance protocol reads.
  values?: Record<string, Value>;
};

// Fills the derived convenience fields from the generic map. Absent when the
// event does not declare the corresponding socket.
export function withLegacyFields(payload: EventPayload): EventPayload {
  const v = payload.values ?? {};
  const first = (id: string): unknown => (v[id] ? (v[id].data as unknown[])[0] : undefined);
  delete payload.boolParameter;
  delete payload.intParameter;
  delete payload.floatParameter;
  delete payload.expectedDuration;
  if (v.boolParameter) {
    payload.boolParameter = Boolean(first("boolParameter"));
  }
  if (v.intParameter) {
    payload.intParameter = Math.trunc(Number(first("intParameter")));
  }
  if (v.floatParameter) {
    payload.floatParameter = Number(first("floatParameter"));
  }
  if (v.expectedDuration) {
    payload.expectedDuration = Number(first("expectedDuration"));
  }
  return payload;
}

// Shape of a KHR_interactivity conformance-corpus test-oracle JSON file. Env
// neutral: describing it here doesn't require file I/O.
export type TestJson = {
  glbFileName: string;
  name: string;
  tests: Array<{
    name: string;
    entryPoints: Array<{ name: string; nodeId: number; delayedExecutionTime?: number }>;
    subTests: Array<{
      name: string;
      resultVarId: number;
      successResultVarId: number;
      resultVarType: ValueType;
      expectedResultValue: Array<number | boolean>;
    }>;
  }>;
};

// Identifies a conformance test case by file path; the paths are only ever
// touched by node.ts, which is the sole place that reads them from disk.
export type TestEntry = {
  name: string;
  glbPath: string;
  testPath: string;
};

export type TestResult = { ok: boolean; failures: string[] };

export type ExecuteOptions = {
  maxIterations?: number;
  tickStep?: number;
};

// Picks the graph the extension designates as the default: the spec's
// `extensions.KHR_interactivity.graph` index ("implicitly zero" when absent;
// the extension object is invalid if it is not a non-negative integer below
// graphs.length). Returns the element of the input JSON as-is (never mutates
// or copies it); createRuntime / InteractivityRuntime normalize it themselves.
export function resolveGraph(gltf: any): Graph {
  const inter = gltf.extensions?.KHR_interactivity;
  if (!inter) {
    throw new Error("Missing KHR_interactivity.");
  }
  // Spec "Validation": throws InteractivityValidationError when the extension
  // object is invalid (also when the selected default graph is invalid, in
  // which case no graph of the extension may run).
  const { selectedGraph } = assertValidExtension(inter);
  return inter.graphs[selectedGraph ?? 0] as Graph;
}

// Khronos' graph.schema.json has no required properties and every array has
// minItems: 1, so a legal graph omits an empty types/variables/events/
// declarations/nodes array. Everything downstream indexes these unchecked, so
// the entry points (createRuntime, InteractivityRuntime) call this once and
// work on the result. Returns a NEW shallow copy; the input is never mutated.
function normalizeFlowSockets(flows: GraphNode["flows"]): GraphNode["flows"] {
  if (!flows || Object.values(flows).every((f) => typeof f.socket === "string")) {
    return flows;
  }
  return Object.fromEntries(Object.entries(flows).map(([key, f]) => [key, { ...f, socket: f.socket ?? "in" }]));
}

export function normalizeGraph(graph: Partial<Graph>): Graph {
  // Spec "Declarations": an operation the implementation does not support
  // (including one declared under an unsupported extension, even if it reuses
  // a core op name such as math/pi) is a no-op. Blank its `op` so no op
  // switch can match it.
  const declarations: GraphDeclaration[] = (graph.declarations ?? []).map((decl) =>
    isSupportedDeclaration(decl.op, decl.extension) ? decl : { ...decl, op: "", unsupportedOp: decl.op }
  );
  // Spec "Configuration": an invalid configuration means the op's default
  // configuration; resolve that once here so no op reader re-validates.
  const nodes = (graph.nodes ?? []).map((node) => {
    const configuration = normalizeConfiguration(declarations[node.declaration]?.op ?? "", node.configuration);
    // Spec "Flows" (Specification.adoc L5397): an omitted `socket` on a flow
    // link targets the default input flow socket "in". Resolve it once here so
    // no activation path (immediate, queued or deferred) sees `undefined`.
    const flows = normalizeFlowSockets(node.flows);
    if (configuration === node.configuration && flows === node.flows) {
      return node;
    }
    return { ...node, configuration: configuration as GraphNode["configuration"], flows };
  });
  return {
    ...graph,
    types: graph.types ?? [],
    variables: graph.variables ?? [],
    events: graph.events ?? [],
    declarations,
    nodes
  };
}

// Thin wrappers over @gltfi/kernel's animation.ts (see that module's header
// comment for why the actual accessor-decoding/timeline/sampling logic lives
// there instead of here — it's behavior-preserving extraction, not a
// rewrite): every one of these functions used to contain the full body
// inline; the RuntimeGraph-specific bits (glbBin lookup, node/onPointerSet/
// onDirty/animationRuntimes bookkeeping) are all that's left here.
function accessorHost(runtime: RuntimeGraph): { gltf: any; glbBin: DataView | null; buffers: ReadonlyArray<DataView | null> | null; objectModelExtensions: ObjectModelRegistry } {
  return { gltf: runtime.gltf, glbBin: runtime.glbBin, buffers: runtime.buffers, objectModelExtensions: runtime.objectModelExtensions };
}

function getAnimationTimeRange(runtime: RuntimeGraph, animationIndex: number): { min: number; max: number } {
  return kernelGetAnimationTimeRange(accessorHost(runtime), animationIndex);
}

function applyAnimationAt(runtime: RuntimeGraph, animationIndex: number, requested: number) {
  const result = kernelApplyAnimationAt(accessorHost(runtime), animationIndex, requested, (pointer, value) => {
    runtime.onPointerSet?.(pointer, value);
  });
  if (!result) {
    return;
  }
  if (result.wroteAny) {
    runtime.onDirty?.();
  }
  const state = runtime.animationRuntimes.get(animationIndex) ?? { playhead: 0, virtualPlayhead: 0 };
  state.playhead = result.t;
  state.virtualPlayhead = requested;
  runtime.animationRuntimes.set(animationIndex, state);
}

function prepareGltfData(gltf: any) {
  const cloned = JSON.parse(JSON.stringify(gltf));
  const nodes = cloned.nodes ?? [];
  const parents = new Array(nodes.length).fill(-1);
  nodes.forEach((node: any, index: number) => {
    (node.children ?? []).forEach((child: number) => {
      parents[child] = index;
    });
  });
  nodes.forEach((node: any, index: number) => {
    if (parents[index] >= 0) {
      node.parent = parents[index];
    }
  });
  return cloned;
}

function getConfigValue(node: GraphNode, key: string) {
  const entry = node.configuration?.[key];
  if (!entry) {
    return undefined;
  }
  const parsed = entry.value.map((item) => parseScalar(item));
  return parsed.length === 1 ? parsed[0] : parsed;
}

// The (already validated -- see normalizeGraph) `cases` of a flow/switch or
// math/switch node as a set of ints.
function switchCases(node: GraphNode): Set<number> {
  return new Set((node.configuration?.cases?.value ?? []).map(Number));
}

function getNodeValue(graph: Graph, node: GraphNode, key: string): Value | NodeRef | undefined {
  const entry = node.values?.[key];
  if (!entry) {
    return undefined;
  }
  if ("node" in entry) {
    return { node: entry.node, socket: entry.socket ?? "value" };
  }
  const signature = graph.types[entry.type]?.signature ?? "float";
  return toValue(signature, entry.value);
}

// The value cache of a runtime, as the interpreter itself uses it. `map` is what
// a host sees as `runtime.nodeOutputs`. `seen` turns true, for good, the first
// time anything outside these functions reads or assigns that property: from
// then on somebody may hold the Map, so it has to stay the same object.
type ValueCache = { map: RuntimeGraph["nodeOutputs"]; seen: boolean };
const VALUE_CACHE = Symbol("valueCache");
type WithValueCache = RuntimeGraph & { [VALUE_CACHE]?: ValueCache };

// Makes `runtime.nodeOutputs` an accessor over a new ValueCache.
function installValueCache(runtime: RuntimeGraph, map: RuntimeGraph["nodeOutputs"], seen: boolean): ValueCache {
  const cache: ValueCache = { map, seen };
  Object.defineProperty(runtime, VALUE_CACHE, { value: cache, enumerable: false, configurable: true });
  Object.defineProperty(runtime, "nodeOutputs", {
    enumerable: true,
    configurable: true,
    get() {
      cache.seen = true;
      return cache.map;
    },
    set(next: RuntimeGraph["nodeOutputs"]) {
      cache.seen = true;
      cache.map = next;
    }
  });
  return cache;
}

// A RuntimeGraph that did not come from createRuntime (a host's `{ ...runtime }`)
// has a plain `nodeOutputs` property, whose Map is in the host's hands.
function valueCache(runtime: RuntimeGraph): ValueCache {
  return (runtime as WithValueCache)[VALUE_CACHE] ?? installValueCache(runtime, runtime.nodeOutputs, true);
}

function getOutputCached(runtime: RuntimeGraph, nodeId: number, socket: string) {
  const map = valueCache(runtime).map.get(nodeId);
  if (!map) {
    return undefined;
  }
  return map.get(socket);
}

// Empties the per-flow-node value cache by REPLACING the Map, not by
// Map.prototype.clear(), for as long as no host has looked at it. In V8,
// clear() allocates a new backing table and leaves the old table pointing at
// it. Once one of those dead tables has been promoted to the old generation it
// keeps its successor alive through every young-generation collection, the
// successor gets promoted in turn, and so on: each cleared table (with the
// cached Values it still references) is tenured until the next full collection.
// Measured on a 1553-node graph: scavenges took ~3 ms each instead of ~0.1 ms,
// a third of the whole tick time. A fresh Map has nothing pointing forward to
// it, so garbage stays young. A host that has read `runtime.nodeOutputs` keeps
// a Map that is cleared in place, as it always was.
// See docs/design/interpreter-value-cache-gc.md.
function clearNodeOutputs(runtime: RuntimeGraph) {
  const cache = valueCache(runtime);
  if (cache.map.size > 0) {
    if (cache.seen) {
      cache.map.clear();
    } else {
      cache.map = new Map();
    }
  }
}

function setOutput(runtime: RuntimeGraph, nodeId: number, socket: string, value: Value) {
  const outputs = valueCache(runtime).map;
  let map = outputs.get(nodeId);
  if (!map) {
    map = new Map();
    outputs.set(nodeId, map);
  }
  map.set(socket, value);
}

function toIndex(value: unknown): number {
  if (typeof value === "number") {
    return value;
  }
  if (typeof value === "boolean") {
    return value ? 1 : 0;
  }
  if (Array.isArray(value)) {
    return toIndex(value[0]);
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}
// Cycle guard of value evaluation: the (node, socket) pairs whose evaluation is
// in progress for the flow node being executed. A value that is requested
// again while it is still being computed reads as the float default.
//
// This used to be a `Set<string>` of `${nodeId}:${socket}` keys, created per
// flow node and added to / deleted from per evaluation. It is the same guard
// without the per-evaluation string and hash work
// (docs/design/interpreter-cycle-guard.md):
//
// - the pairs in progress are EVAL_IDS/EVAL_SOCKETS[0 .. depth). `depth` is
//   not stored anywhere: it is passed down by value (the `stack` argument of
//   getInput & co. is the depth of the next evaluation, 0 at a flow node), so
//   nothing has to be undone when an evaluation returns or throws, and slots
//   at or above the current depth are never read;
// - a pair can only already be in progress if some step between it and the
//   top went to a node index that is NOT lower than the index it came from
//   (indices that strictly decrease never repeat). EVAL_NOT_LOWER[i] counts
//   such steps among entries 0..i. While that count is 0 and the new step
//   also goes to a lower index, the pair cannot be present and nothing is
//   searched. Valid graphs only have such steps: value links point backward.
//   Everything else takes a search that compares the very keys the Set held.
//
// The arrays are shared by all runtimes of the realm. That is sound because
// evaluation is synchronous and never activates a flow node or calls the
// host, so two evaluations are never in progress at the same time.
type EvalDepth = number;
const EVAL_IDS: number[] = [];
const EVAL_SOCKETS: string[] = [];
const EVAL_NOT_LOWER: number[] = [];

// Enters the evaluation of (nodeId, socket) at `depth`. Returns the depth for
// that evaluation's own input reads, or -1 when the pair is already in
// progress (a cycle). Kept out of evaluateValue so that function's stack frame
// does not grow: deep value chains recurse through it.
function evalEnter(depth: EvalDepth, nodeId: number, socket: string): EvalDepth {
  // `lower`: this step goes from the pair on top to a lower node index. A flow
  // node's own input (depth 0) is not a step and has nothing to collide with.
  let lower = true;
  let notLower = 0;
  if (depth > 0) {
    const from = EVAL_IDS[depth - 1];
    lower = typeof nodeId === "number" && typeof from === "number" && nodeId < from;
    notLower = EVAL_NOT_LOWER[depth - 1];
    if (!lower || notLower > 0) {
      const key = `${nodeId}:${socket}`;
      for (let i = 0; i < depth; i += 1) {
        if (`${EVAL_IDS[i]}:${EVAL_SOCKETS[i]}` === key) {
          return -1;
        }
      }
    }
  }
  EVAL_IDS[depth] = nodeId;
  EVAL_SOCKETS[depth] = socket;
  EVAL_NOT_LOWER[depth] = lower ? notLower : notLower + 1;
  return depth + 1;
}

// `stack` arrives as this evaluation's depth and becomes the depth its own
// input reads pass on (every getInput(..., stack) below).
function evaluateValue(runtime: RuntimeGraph, nodeId: number, socket: string, stack: EvalDepth): Value {
  stack = evalEnter(stack, nodeId, socket);
  if (stack < 0) {
    return defaultValue("float");
  }
  const node = runtime.graph.nodes[nodeId];
  const op = runtime.graph.declarations[node.declaration]?.op ?? "";
  const cached = getOutputCached(runtime, nodeId, socket);
  if (cached) {
    if (
      op !== "event/onTick"
      && op !== "event/onPointerMove"
      && op !== "event/onPointerDown"
      && op !== "event/onPointerUp"
      && op !== "event/onSelect"
      && op !== "event/onHover"
      && op !== "event/onHoverIn"
      && op !== "event/onHoverOut"
    ) {
      return cached;
    }
  }

  let result = defaultValue("float");
  switch (op) {
    case "math/add":
      result = applyBinary(getInput(runtime, nodeId, "a", stack), getInput(runtime, nodeId, "b", stack), (x, y) => x + y);
      break;
    case "math/sub":
      result = applyBinary(getInput(runtime, nodeId, "a", stack), getInput(runtime, nodeId, "b", stack), (x, y) => x - y);
      break;
    case "math/mul": {
      const a = getInput(runtime, nodeId, "a", stack);
      // Spec int math/mul: wraps via Math.imul (a double product loses the
      // low bits above 2^53).
      result = applyBinary(a, getInput(runtime, nodeId, "b", stack), a.type === "int" ? Math.imul : (x, y) => x * y);
      break;
    }
    case "math/div":
      result = applyBinary(getInput(runtime, nodeId, "a", stack), getInput(runtime, nodeId, "b", stack), (x, y) => x / y);
      break;
    case "math/rem":
      result = applyBinary(getInput(runtime, nodeId, "a", stack), getInput(runtime, nodeId, "b", stack), (x, y) => x % y);
      break;
    case "math/abs":
      result = applyUnary(getInput(runtime, nodeId, "a", stack), (x) => Math.abs(x));
      break;
    case "math/ceil":
      result = applyUnary(getInput(runtime, nodeId, "a", stack), (x) => Math.ceil(x));
      break;
    case "math/floor":
      result = applyUnary(getInput(runtime, nodeId, "a", stack), (x) => Math.floor(x));
      break;
    case "math/trunc":
      result = applyUnary(getInput(runtime, nodeId, "a", stack), (x) => Math.trunc(x));
      break;
    case "math/fract":
      result = applyUnary(getInput(runtime, nodeId, "a", stack), (x) => x - Math.floor(x));
      break;
    case "math/sign":
      result = applyUnary(getInput(runtime, nodeId, "a", stack), (x) => Math.sign(x));
      break;
    case "math/sqrt":
      result = applyUnary(getInput(runtime, nodeId, "a", stack), (x) => Math.sqrt(x));
      break;
    case "math/exp":
      result = applyUnary(getInput(runtime, nodeId, "a", stack), (x) => Math.exp(x));
      break;
    case "math/neg":
      result = applyUnary(getInput(runtime, nodeId, "a", stack), (x) => -x);
      break;
    case "math/log":
      result = applyUnary(getInput(runtime, nodeId, "a", stack), (x) => Math.log(x));
      break;
    case "math/log2":
      result = applyUnary(getInput(runtime, nodeId, "a", stack), (x) => Math.log2(x));
      break;
    case "math/log10":
      result = applyUnary(getInput(runtime, nodeId, "a", stack), (x) => Math.log10(x));
      break;
    case "math/pow":
      result = applyBinary(getInput(runtime, nodeId, "a", stack), getInput(runtime, nodeId, "b", stack), (x, y) => Math.pow(x, y));
      break;
    case "math/asin":
      result = applyUnary(getInput(runtime, nodeId, "a", stack), (x) => Math.asin(x));
      break;
    case "math/acos":
      result = applyUnary(getInput(runtime, nodeId, "a", stack), (x) => Math.acos(x));
      break;
    case "math/atan":
      result = applyUnary(getInput(runtime, nodeId, "a", stack), (x) => Math.atan(x));
      break;
    case "math/atan2":
      result = applyBinary(getInput(runtime, nodeId, "a", stack), getInput(runtime, nodeId, "b", stack), (x, y) => Math.atan2(x, y));
      break;
    case "math/sin":
      result = applyUnary(getInput(runtime, nodeId, "a", stack), (x) => Math.sin(x));
      break;
    case "math/cos":
      result = applyUnary(getInput(runtime, nodeId, "a", stack), (x) => Math.cos(x));
      break;
    case "math/tan":
      result = applyUnary(getInput(runtime, nodeId, "a", stack), (x) => Math.tan(x));
      break;
    case "math/sinh":
      result = applyUnary(getInput(runtime, nodeId, "a", stack), (x) => Math.sinh(x));
      break;
    case "math/cosh":
      result = applyUnary(getInput(runtime, nodeId, "a", stack), (x) => Math.cosh(x));
      break;
    case "math/tanh":
      result = applyUnary(getInput(runtime, nodeId, "a", stack), (x) => Math.tanh(x));
      break;
    case "math/asinh":
      result = applyUnary(getInput(runtime, nodeId, "a", stack), (x) => Math.asinh(x));
      break;
    case "math/acosh":
      result = applyUnary(getInput(runtime, nodeId, "a", stack), (x) => Math.acosh(x));
      break;
    case "math/atanh":
      result = applyUnary(getInput(runtime, nodeId, "a", stack), (x) => Math.atanh(x));
      break;
    case "math/cbrt":
      result = applyUnary(getInput(runtime, nodeId, "a", stack), (x) => Math.cbrt(x));
      break;
    case "math/deg":
      result = applyUnary(getInput(runtime, nodeId, "a", stack), (x) => (x * 180) / Math.PI);
      break;
    case "math/rad":
      result = applyUnary(getInput(runtime, nodeId, "a", stack), (x) => (x * Math.PI) / 180);
      break;
    case "math/gt":
      result = boolValue([valueToNumberArray(getInput(runtime, nodeId, "a", stack))[0] > valueToNumberArray(getInput(runtime, nodeId, "b", stack))[0]]);
      break;
    case "math/ge":
      result = boolValue([valueToNumberArray(getInput(runtime, nodeId, "a", stack))[0] >= valueToNumberArray(getInput(runtime, nodeId, "b", stack))[0]]);
      break;
    case "math/lt":
      result = boolValue([valueToNumberArray(getInput(runtime, nodeId, "a", stack))[0] < valueToNumberArray(getInput(runtime, nodeId, "b", stack))[0]]);
      break;
    case "math/le":
      result = boolValue([valueToNumberArray(getInput(runtime, nodeId, "a", stack))[0] <= valueToNumberArray(getInput(runtime, nodeId, "b", stack))[0]]);
      break;
    case "math/eq": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      const b = valueToNumberArray(getInput(runtime, nodeId, "b", stack));
      const [left, right] = broadcast(a, b);
      const matches = left.every((item, index) => item === (right[index] ?? right[0]));
      result = boolValue([matches]);
      break;
    }
    case "ref/eq": {
      const a = getInput(runtime, nodeId, "a", stack);
      const b = getInput(runtime, nodeId, "b", stack);
      const refOf = (v: Value) => (v.type === "ref" ? String(v.data[0] ?? "") : "");
      result = boolValue([refOf(a) === refOf(b)]);
      break;
    }
    case "math/and": {
      const a = getInput(runtime, nodeId, "a", stack);
      const b = getInput(runtime, nodeId, "b", stack);
      if (a.type === "bool" || b.type === "bool") {
        const left = valueToNumberArray(a).map((item) => Boolean(item));
        const right = valueToNumberArray(b).map((item) => Boolean(item));
        const [l, r] = broadcast(left.map((item) => (item ? 1 : 0)), right.map((item) => (item ? 1 : 0)));
        result = boolValue(l.map((item, index) => Boolean(item) && Boolean(r[index] ?? r[0])));
      } else {
        result = intValue(applyBinary(a, b, (x, y) => (x | 0) & (y | 0), "int").data as number[]);
      }
      break;
    }
    case "math/or": {
      const a = getInput(runtime, nodeId, "a", stack);
      const b = getInput(runtime, nodeId, "b", stack);
      if (a.type === "bool" || b.type === "bool") {
        const left = valueToNumberArray(a).map((item) => Boolean(item));
        const right = valueToNumberArray(b).map((item) => Boolean(item));
        const [l, r] = broadcast(left.map((item) => (item ? 1 : 0)), right.map((item) => (item ? 1 : 0)));
        result = boolValue(l.map((item, index) => Boolean(item) || Boolean(r[index] ?? r[0])));
      } else {
        result = intValue(applyBinary(a, b, (x, y) => (x | 0) | (y | 0), "int").data as number[]);
      }
      break;
    }
    case "math/xor": {
      const a = getInput(runtime, nodeId, "a", stack);
      const b = getInput(runtime, nodeId, "b", stack);
      if (a.type === "bool" || b.type === "bool") {
        const left = valueToNumberArray(a).map((item) => Boolean(item));
        const right = valueToNumberArray(b).map((item) => Boolean(item));
        const [l, r] = broadcast(left.map((item) => (item ? 1 : 0)), right.map((item) => (item ? 1 : 0)));
        result = boolValue(l.map((item, index) => Boolean(item) !== Boolean(r[index] ?? r[0])));
      } else {
        result = intValue(applyBinary(a, b, (x, y) => (x | 0) ^ (y | 0), "int").data as number[]);
      }
      break;
    }
    case "math/not": {
      const a = getInput(runtime, nodeId, "a", stack);
      if (a.type === "bool") {
        const out = (a.data as boolean[]).map((item) => !item);
        result = boolValue(out);
      } else {
        result = intValue(valueToNumberArray(a).map((item) => ~item));
      }
      break;
    }
    case "math/lsl":
      result = intValue(applyBinary(getInput(runtime, nodeId, "a", stack), getInput(runtime, nodeId, "b", stack), (x, y) => (x | 0) << (y | 0), "int").data as number[]);
      break;
    case "math/asr":
      result = intValue(applyBinary(getInput(runtime, nodeId, "a", stack), getInput(runtime, nodeId, "b", stack), (x, y) => (x | 0) >> (y | 0), "int").data as number[]);
      break;
    case "math/clz":
      result = intValue(applyUnary(getInput(runtime, nodeId, "a", stack), (x) => Math.clz32(x), "int").data as number[]);
      break;
    case "math/ctz":
      result = intValue(applyUnary(getInput(runtime, nodeId, "a", stack), (x) => (x | 0) === 0 ? 32 : Math.clz32(x & -x) ^ 31, "int").data as number[]);
      break;
    case "math/popcnt":
      result = intValue(applyUnary(getInput(runtime, nodeId, "a", stack), (x) => {
        let v = x >>> 0;
        let count = 0;
        while (v) {
          count += v & 1;
          v >>>= 1;
        }
        return count;
      }, "int").data as number[]);
      break;
    case "math/min":
      result = applyBinary(getInput(runtime, nodeId, "a", stack), getInput(runtime, nodeId, "b", stack), (x, y) => Math.min(x, y));
      break;
    case "math/max":
      result = applyBinary(getInput(runtime, nodeId, "a", stack), getInput(runtime, nodeId, "b", stack), (x, y) => Math.max(x, y));
      break;
    case "math/clamp": {
      const a = getInput(runtime, nodeId, "a", stack);
      const b = getInput(runtime, nodeId, "b", stack);
      const c = getInput(runtime, nodeId, "c", stack);
      const aNum = valueToNumberArray(a);
      const bNum = valueToNumberArray(b);
      const cNum = valueToNumberArray(c);
      const [bb, cc] = broadcast(bNum, cNum);
      // Spec L759-L782: min(max(a, min(b, c)), max(b, c)) -- correct when b > c.
      const out = aNum.map((item, index) => {
        const lo = bb[index] ?? bb[0];
        const hi = cc[index] ?? cc[0];
        return Math.min(Math.max(item, Math.min(lo, hi)), Math.max(lo, hi));
      });
      result = a.type === "int" ? intValue(out) : floatValue(out);
      break;
    }
    case "math/mix": {
      const a = getInput(runtime, nodeId, "a", stack);
      const b = getInput(runtime, nodeId, "b", stack);
      const c = getInput(runtime, nodeId, "c", stack);
      // Spec L803: `c` has the same type as a and b; component-wise
      // out[i] = (1 - c[i]) * a[i] + c[i] * b[i]; NaN propagates (spec L470).
      const bv = valueToNumberArray(b);
      const cv = valueToNumberArray(c);
      const out = valueToNumberArray(a).map((item, index) => (1 - cv[index]) * item + cv[index] * bv[index]);
      result = floatValue(out);
      break;
    }
    case "math/select": {
      const condition = getInput(runtime, nodeId, "condition", stack);
      const a = getInput(runtime, nodeId, "a", stack);
      const b = getInput(runtime, nodeId, "b", stack);
      const cond = valueToNumberArray(condition).map((item) => Boolean(item));
      const aNum = valueToNumberArray(a);
      const bNum = valueToNumberArray(b);
      if (cond.length === 1) {
        result = cond[0] ? cloneValue(a) : cloneValue(b);
      } else {
        const out = aNum.map((item, index) => (cond[index] ? item : bNum[index] ?? bNum[0]));
        result = floatValue(out);
      }
      break;
    }
    case "math/length": {
      // Spec L1485-L1520: floatN includes scalar float (hypot semantics).
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      const len = Math.hypot(...a);
      result = floatValue([len]);
      break;
    }
    case "math/dot": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      const b = valueToNumberArray(getInput(runtime, nodeId, "b", stack));
      const len = Math.min(a.length, b.length);
      let sum = 0;
      for (let i = 0; i < len; i += 1) {
        sum += a[i] * b[i];
      }
      result = floatValue([sum]);
      break;
    }
    case "math/normalize": {
      // Spec L1526-L1547: length zero/NaN/+inf => isValid false, value all +0.
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      const len = Math.hypot(...a);
      if (!(len > 0) || len === Infinity) {
        setOutput(runtime, nodeId, "isValid", boolValue([false]));
        result = floatValue(a.map(() => 0));
      } else {
        setOutput(runtime, nodeId, "isValid", boolValue([true]));
        result = floatValue(a.map((item) => item / len));
      }
      break;
    }
    case "math/isNaN": {
      // Spec L923-L952: scalar float only.
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      result = boolValue([Number.isNaN(a[0])]);
      break;
    }
    case "math/isInf": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      result = boolValue([a[0] === Infinity || a[0] === -Infinity]);
      break;
    }
    case "math/saturate": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      result = floatValue(a.map((item) => Math.min(Math.max(item, 0), 1)));
      break;
    }
    case "math/E":
      result = floatValue([Math.E]);
      break;
    case "math/Pi":
      result = floatValue([Math.PI]);
      break;
    case "math/NaN":
      result = floatValue([NaN]);
      break;
    case "math/Inf":
      result = floatValue([Infinity]);
      break;
    case "math/random": {
      runtime.randomState = (1664525 * runtime.randomState + 1013904223) >>> 0;
      result = floatValue([runtime.randomState / 0xffffffff]);
      break;
    }
    case "math/combine2": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      const b = valueToNumberArray(getInput(runtime, nodeId, "b", stack));
      result = { type: "float2", data: [a[0], b[0]] };
      break;
    }
    case "math/combine3": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      const b = valueToNumberArray(getInput(runtime, nodeId, "b", stack));
      const c = valueToNumberArray(getInput(runtime, nodeId, "c", stack));
      result = { type: "float3", data: [a[0], b[0], c[0]] };
      break;
    }
    case "math/combine4": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      const b = valueToNumberArray(getInput(runtime, nodeId, "b", stack));
      const c = valueToNumberArray(getInput(runtime, nodeId, "c", stack));
      const d = valueToNumberArray(getInput(runtime, nodeId, "d", stack));
      result = { type: "float4", data: [a[0], b[0], c[0], d[0]] };
      break;
    }
    case "math/combine4x4": {
      const values = ["a","b","c","d","e","f","g","h","i","j","k","l","m","n","o","p"].map((key) => valueToNumberArray(getInput(runtime, nodeId, key, stack))[0]);
      result = { type: "float4x4", data: values };
      break;
    }
    case "math/extract2": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      setOutput(runtime, nodeId, "0", floatValue([a[0]]));
      setOutput(runtime, nodeId, "1", floatValue([a[1]]));
      result = floatValue([a[0]]);
      break;
    }
    case "math/extract3": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      setOutput(runtime, nodeId, "0", floatValue([a[0]]));
      setOutput(runtime, nodeId, "1", floatValue([a[1]]));
      setOutput(runtime, nodeId, "2", floatValue([a[2]]));
      result = floatValue([a[0]]);
      break;
    }
    case "math/extract4": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      setOutput(runtime, nodeId, "0", floatValue([a[0]]));
      setOutput(runtime, nodeId, "1", floatValue([a[1]]));
      setOutput(runtime, nodeId, "2", floatValue([a[2]]));
      setOutput(runtime, nodeId, "3", floatValue([a[3]]));
      result = floatValue([a[0]]);
      break;
    }
    case "math/extract4x4": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      for (let i = 0; i < 16; i += 1) {
        setOutput(runtime, nodeId, `${i}`, floatValue([a[i]]));
      }
      result = floatValue([a[0]]);
      break;
    }
    case "math/matMul": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      const b = valueToNumberArray(getInput(runtime, nodeId, "b", stack));
      if (a.length === 4) {
        result = { type: "float2x2", data: mat2Mul(a, b) };
      } else if (a.length === 9) {
        result = { type: "float3x3", data: mat3Mul(a, b) };
      } else {
        result = { type: "float4x4", data: mat4Mul(a, b) };
      }
      break;
    }
    case "math/cross": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      const b = valueToNumberArray(getInput(runtime, nodeId, "b", stack));
      result = {
        type: "float3",
        data: [
          a[1] * b[2] - a[2] * b[1],
          a[2] * b[0] - a[0] * b[2],
          a[0] * b[1] - a[1] * b[0]
        ]
      };
      break;
    }
    case "math/combine2x2": {
      const values = ["a", "b", "c", "d"].map((key) => valueToNumberArray(getInput(runtime, nodeId, key, stack))[0]);
      result = { type: "float2x2", data: values };
      break;
    }
    case "math/combine3x3": {
      const values = ["a", "b", "c", "d", "e", "f", "g", "h", "i"].map((key) => valueToNumberArray(getInput(runtime, nodeId, key, stack))[0]);
      result = { type: "float3x3", data: values };
      break;
    }
    case "math/extract2x2": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      for (let i = 0; i < 4; i += 1) {
        setOutput(runtime, nodeId, `${i}`, floatValue([a[i]]));
      }
      result = floatValue([a[0]]);
      break;
    }
    case "math/extract3x3": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      for (let i = 0; i < 9; i += 1) {
        setOutput(runtime, nodeId, `${i}`, floatValue([a[i]]));
      }
      result = floatValue([a[0]]);
      break;
    }
    case "math/matMul2x2": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      const b = valueToNumberArray(getInput(runtime, nodeId, "b", stack));
      result = { type: "float2x2", data: mat2Mul(a, b) };
      break;
    }
    case "math/matMul3x3": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      const b = valueToNumberArray(getInput(runtime, nodeId, "b", stack));
      result = { type: "float3x3", data: mat3Mul(a, b) };
      break;
    }
    case "math/transpose2x2": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      result = { type: "float2x2", data: [a[0], a[2], a[1], a[3]] };
      break;
    }
    case "math/transpose3x3": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      result = { type: "float3x3", data: [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]] };
      break;
    }
    case "math/determinant2x2": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      result = floatValue([mat2Determinant(a)]);
      break;
    }
    case "math/determinant3x3": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      result = floatValue([mat3Determinant(a)]);
      break;
    }
    case "math/inverse2x2": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      const { value, isValid } = mat2Invert(a);
      setOutput(runtime, nodeId, "isValid", boolValue([isValid]));
      result = { type: "float2x2", data: value };
      break;
    }
    case "math/inverse3x3": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      const { value, isValid } = mat3Invert(a);
      setOutput(runtime, nodeId, "isValid", boolValue([isValid]));
      result = { type: "float3x3", data: value };
      break;
    }
    case "math/transpose": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      if (a.length === 4) {
        result = { type: "float2x2", data: [a[0], a[2], a[1], a[3]] };
      } else if (a.length === 9) {
        result = { type: "float3x3", data: [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]] };
      } else {
        result = { type: "float4x4", data: mat4Transpose(a) };
      }
      break;
    }
    case "math/determinant": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      if (a.length === 4) {
        result = floatValue([mat2Determinant(a)]);
      } else if (a.length === 9) {
        result = floatValue([mat3Determinant(a)]);
      } else {
        result = floatValue([mat4Determinant(a)]);
      }
      break;
    }
    case "math/inverse": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      const inverted = a.length === 4 ? mat2Invert(a) : a.length === 9 ? mat3Invert(a) : mat4Invert(a);
      setOutput(runtime, nodeId, "isValid", boolValue([inverted.isValid]));
      const type = a.length === 4 ? "float2x2" : a.length === 9 ? "float3x3" : "float4x4";
      result = { type: type as ValueType, data: inverted.value };
      break;
    }
    case "math/round": {
      const a = getInput(runtime, nodeId, "a", stack);
      // Half-way cases round away from zero (unlike Math.round for negatives).
      result = applyUnary(a, (x) => Math.sign(x) * Math.round(Math.abs(x)));
      break;
    }
    case "math/Tau":
      result = floatValue([6.283185307179586]);
      break;
    case "math/smoothStep": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      const b = valueToNumberArray(getInput(runtime, nodeId, "b", stack));
      const c = getInput(runtime, nodeId, "c", stack);
      const cNum = valueToNumberArray(c);
      const out = cNum.map((cv, i) => {
        const av = a[i] ?? a[0];
        const bv = b[i] ?? b[0];
        const t = Math.min(1, Math.max(0, (cv - Math.min(av, bv)) / Math.abs(bv - av)));
        return t * t * (3 - 2 * t);
      });
      result = { type: c.type, data: out } as Value;
      break;
    }
    case "math/slerp": {
      const aVal = getInput(runtime, nodeId, "a", stack);
      const a = valueToNumberArray(aVal);
      const b = valueToNumberArray(getInput(runtime, nodeId, "b", stack));
      const t = valueToNumberArray(getInput(runtime, nodeId, "c", stack))[0] ?? 0;
      result = { type: aVal.type, data: vectorSlerp(a, b, t) } as Value;
      break;
    }
    case "math/quatSlerp": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      const b = valueToNumberArray(getInput(runtime, nodeId, "b", stack));
      const t = valueToNumberArray(getInput(runtime, nodeId, "c", stack))[0] ?? 0;
      result = { type: "float4", data: quatSlerp(a, b, t) };
      break;
    }
    case "math/quatFromAngles": {
      const order = (getConfigValue(node, "order") as string | undefined) ?? "yxz";
      const angles: Record<string, number> = {
        x: valueToNumberArray(getInput(runtime, nodeId, "x", stack))[0] ?? 0,
        y: valueToNumberArray(getInput(runtime, nodeId, "y", stack))[0] ?? 0,
        z: valueToNumberArray(getInput(runtime, nodeId, "z", stack))[0] ?? 0
      };
      const axes: Record<string, number[]> = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
      let q = [0, 0, 0, 1];
      // Intrinsic Tait-Bryan rotations compose left-to-right in the given order.
      for (const axis of order.split("")) {
        const rotation = quatFromAxisAngle(axes[axis] ?? [0, 0, 0], angles[axis] ?? 0);
        q = quatMul(q, rotation);
      }
      result = { type: "float4", data: q };
      break;
    }
    case "math/rgbToOkLCh": {
      const r = valueToNumberArray(getInput(runtime, nodeId, "r", stack))[0] ?? 0;
      const g = valueToNumberArray(getInput(runtime, nodeId, "g", stack))[0] ?? 0;
      const bIn = valueToNumberArray(getInput(runtime, nodeId, "b", stack))[0] ?? 0;
      const Lp = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * bIn);
      const Mp = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * bIn);
      const Sp = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * bIn);
      const L = 0.2104542553 * Lp + 0.7936177850 * Mp - 0.0040720468 * Sp;
      const aLab = 1.9779984951 * Lp - 2.4285922050 * Mp + 0.4505937099 * Sp;
      const bLab = 0.0259040371 * Lp + 0.7827717662 * Mp - 0.8086757660 * Sp;
      const C = Math.sqrt(aLab * aLab + bLab * bLab);
      const H = Math.atan2(bLab, aLab);
      setOutput(runtime, nodeId, "l", floatValue([L]));
      setOutput(runtime, nodeId, "c", floatValue([C]));
      setOutput(runtime, nodeId, "h", floatValue([H]));
      result = socket === "c" ? floatValue([C]) : socket === "h" ? floatValue([H]) : floatValue([L]);
      break;
    }
    case "math/rgbFromOkLCh": {
      const L = valueToNumberArray(getInput(runtime, nodeId, "l", stack))[0] ?? 0;
      const C = valueToNumberArray(getInput(runtime, nodeId, "c", stack))[0] ?? 0;
      const H = valueToNumberArray(getInput(runtime, nodeId, "h", stack))[0] ?? 0;
      const aLab = C * Math.cos(H);
      const bLab = C * Math.sin(H);
      const Lp = (L + 0.3963377774 * aLab + 0.2158037573 * bLab) ** 3;
      const Mp = (L - 0.1055613458 * aLab - 0.0638541728 * bLab) ** 3;
      const Sp = (L - 0.0894841775 * aLab - 1.2914855480 * bLab) ** 3;
      const r = 4.0767416621 * Lp - 3.3077115913 * Mp + 0.2309699292 * Sp;
      const g = -1.2684380046 * Lp + 2.6097574011 * Mp - 0.3413193965 * Sp;
      const b = -0.0041960863 * Lp - 0.7034186147 * Mp + 1.7076147010 * Sp;
      setOutput(runtime, nodeId, "r", floatValue([r]));
      setOutput(runtime, nodeId, "g", floatValue([g]));
      setOutput(runtime, nodeId, "b", floatValue([b]));
      result = socket === "g" ? floatValue([g]) : socket === "b" ? floatValue([b]) : floatValue([r]);
      break;
    }
    case "math/transform": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      const b = valueToNumberArray(getInput(runtime, nodeId, "b", stack));
      // Spec L1652-L1683: a = vector, b = matrix of matching dimension; no implicit w.
      const transformed = transformVec(a, b);
      result = { type: (a.length === 2 ? "float2" : a.length === 3 ? "float3" : "float4") as "float2", data: transformed };
      break;
    }
    case "math/matCompose": {
      const t = valueToNumberArray(getInput(runtime, nodeId, "translation", stack));
      const r = valueToNumberArray(getInput(runtime, nodeId, "rotation", stack));
      const s = valueToNumberArray(getInput(runtime, nodeId, "scale", stack));
      result = { type: "float4x4", data: mat4Compose(t, r, s) };
      break;
    }
    case "math/matDecompose": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      const { translation, rotation, scale } = mat4Decompose(a); // spec L1884: no isValid
      setOutput(runtime, nodeId, "translation", { type: "float3", data: translation });
      setOutput(runtime, nodeId, "rotation", { type: "float4", data: rotation });
      setOutput(runtime, nodeId, "scale", { type: "float3", data: scale });
      result = { type: "float3", data: translation };
      break;
    }
    case "math/quatMul": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      const b = valueToNumberArray(getInput(runtime, nodeId, "b", stack));
      result = { type: "float4", data: quatMul(a, b) };
      break;
    }
    case "math/quatConjugate": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      result = { type: "float4", data: [-a[0], -a[1], -a[2], a[3]] };
      break;
    }
    case "math/quatFromAxisAngle": {
      const axis = valueToNumberArray(getInput(runtime, nodeId, "axis", stack));
      const angle = valueToNumberArray(getInput(runtime, nodeId, "angle", stack))[0] ?? 0;
      result = { type: "float4", data: quatFromAxisAngle(axis, angle) };
      break;
    }
    case "math/quatToAxisAngle": {
      const q = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      const { axis, angle } = quatToAxisAngle(q);
      setOutput(runtime, nodeId, "axis", { type: "float3", data: axis });
      setOutput(runtime, nodeId, "angle", floatValue([angle]));
      result = { type: "float3", data: axis };
      break;
    }
    case "math/quatFromDirections": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      const b = valueToNumberArray(getInput(runtime, nodeId, "b", stack));
      result = { type: "float4", data: quatFromDirections(a, b) };
      break;
    }
    case "math/quatFromUpForward": {
      const up = valueToNumberArray(getInput(runtime, nodeId, "up", stack));
      const forward = valueToNumberArray(getInput(runtime, nodeId, "forward", stack));
      result = { type: "float4", data: quatFromUpForward(up, forward) };
      break;
    }
    case "math/quatAngleBetween": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      const b = valueToNumberArray(getInput(runtime, nodeId, "b", stack));
      result = floatValue([quatAngleBetween(a, b)]);
      break;
    }
    case "math/rotate2D": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      const angle = valueToNumberArray(getInput(runtime, nodeId, "angle", stack))[0] ?? 0;
      result = { type: "float2", data: rotate2D(a, angle) };
      break;
    }
    case "math/rotate3D": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      const r = valueToNumberArray(getInput(runtime, nodeId, "rotation", stack));
      // Spec formula: v' = v + 2*cross(q.xyz, cross(q.xyz, v) + q.w * v),
      // applied without normalizing the quaternion.
      const qx = r[0] ?? 0, qy = r[1] ?? 0, qz = r[2] ?? 0, qw = r[3] ?? 1;
      const cx = qy * (a[2] ?? 0) - qz * (a[1] ?? 0) + qw * (a[0] ?? 0);
      const cy = qz * (a[0] ?? 0) - qx * (a[2] ?? 0) + qw * (a[1] ?? 0);
      const cz = qx * (a[1] ?? 0) - qy * (a[0] ?? 0) + qw * (a[2] ?? 0);
      result = {
        type: "float3",
        data: [
          (a[0] ?? 0) + 2 * (qy * cz - qz * cy),
          (a[1] ?? 0) + 2 * (qz * cx - qx * cz),
          (a[2] ?? 0) + 2 * (qx * cy - qy * cx)
        ]
      };
      break;
    }
    case "math/switch": {
      const selection = valueToNumberArray(getInput(runtime, nodeId, "selection", stack))[0] ?? 0;
      // Spec math/switch: the per-case sockets exist only for configured
      // `cases`; a selection not in `cases` yields `default` even if the JSON
      // happens to carry a same-named socket.
      const valueKey = `${selection}`;
      const value =
        (switchCases(node).has(selection) ? getInputOptional(runtime, nodeId, valueKey, stack) : null)
        ?? getInput(runtime, nodeId, "default", stack);
      result = cloneValue(value);
      break;
    }
    case "pointer/get": {
      const { value, isValid } = handlePointerGet(runtime, nodeId, stack);
      setOutput(runtime, nodeId, "isValid", boolValue([isValid]));
      result = value;
      break;
    }
    case "type/intToFloat": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      result = floatValue([a[0] ?? 0]);
      break;
    }
    case "type/boolToInt": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      result = intValue([a[0] ? 1 : 0]);
      break;
    }
    case "type/boolToFloat": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      result = floatValue([a[0] ? 1 : 0]);
      break;
    }
    case "type/intToBool": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      result = boolValue([(a[0] ?? 0) !== 0]);
      break;
    }
    case "type/floatToBool": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      const x = a[0] ?? 0;
      result = boolValue([!Number.isNaN(x) && x !== 0]);
      break;
    }
    case "type/floatToInt": {
      const a = valueToNumberArray(getInput(runtime, nodeId, "a", stack));
      result = intValue([a[0] ?? 0]);
      break;
    }
    case "variable/get": {
      const variableIndex = getConfigValue(node, "variable");
      const index = toIndex(variableIndex);
      result = cloneValue(runtime.variables[index] ?? defaultValue("float"));
      break;
    }
    case "event/onStart": {
      if (socket === "event") {
        result = { type: "ref", data: ["event:onStart"] };
      }
      break;
    }
    case "event/onTick": {
      if (socket === "event") {
        result = { type: "ref", data: ["event:onTick"] };
      } else if (socket === "timeSinceLastTick") {
        result = floatValue([runtime.scheduler.lastTickDelta]);
      } else if (socket === "timeSinceStart") {
        result = floatValue([runtime.scheduler.tickCount === 0 ? 0 : runtime.scheduler.time]);
      } else {
        result = floatValue([runtime.scheduler.time]);
      }
      break;
    }
    case "event/onPointerMove":
    case "event/onPointerDown":
    case "event/onPointerUp": {
      if (socket === "x") {
        result = floatValue([runtime.pointerX]);
      } else if (socket === "y") {
        result = floatValue([runtime.pointerY]);
      } else if (socket === "position") {
        result = { type: "float2", data: [runtime.pointerX, runtime.pointerY] };
      }
      break;
    }
    case "event/onSelect": {
      // KHR_node_selectability sockets: selectedNode is a node reference.
      if (socket === "selectedNode") {
        const index = runtime.selectedNodeIndex;
        result = { type: "ref" as ValueType, data: [index >= 0 ? `/nodes/${index}` : ""] };
      } else if (socket === "selectionPoint") {
        result = { type: "float3" as ValueType, data: [...runtime.selectionPoint] };
      } else if (socket === "selectionRayOrigin") {
        result = { type: "float3" as ValueType, data: [...runtime.selectionRayOrigin] };
      } else if (socket === "controllerIndex") {
        result = intValue([0]);
      } else if (socket === "event") {
        result = { type: "ref" as ValueType, data: ["event:onSelect"] };
      }
      break;
    }
    case "event/onHoverIn":
    case "event/onHoverOut": {
      // KHR_node_hoverability sockets: hoveredNode is a node reference.
      if (socket === "hoveredNode") {
        const index = runtime.hoveredNodeIndex;
        result = { type: "ref" as ValueType, data: [index >= 0 ? `/nodes/${index}` : ""] };
      } else if (socket === "controllerIndex") {
        result = intValue([0]);
      } else if (socket === "event") {
        result = { type: "ref" as ValueType, data: [`event:${op === "event/onHoverIn" ? "onHoverIn" : "onHoverOut"}`] };
      }
      break;
    }
    case "event/onHover": {
      if (socket === "hoveredNodeIndex") {
        result = intValue([runtime.hoveredNodeIndex]);
      } else if (socket === "hoverPoint") {
        result = { type: "float3" as ValueType, data: [...runtime.hoverPoint] };
      }
      break;
    }
    case "event/send":
    case "event/receive": {
      if (socket === "event") {
        const eventIndex = getConfigValue(node, "event") as number | undefined;
        result = { type: "ref", data: [eventIndex === undefined ? "" : `event:custom:${eventIndex}`] };
        break;
      }
      const payload = getEventPayload(runtime, node);
      // Spec L4573-L4586 / L5046-L5088: output value sockets are exactly those of
      // the custom event definition; values not set by the sender hold the
      // definition's initial value or the type-default. All receivers of one
      // occurrence see the same values. Undeclared sockets yield nothing.
      const receiveEvent = getConfigValue(node, "event") as number | undefined;
      const generic = payload.values?.[socket] ?? (receiveEvent === undefined ? undefined : eventSocketDefault(runtime, receiveEvent, socket));
      if (generic) {
        result = cloneValue(generic);
      }
      break;
    }
    case "flow/for": {
      const state = runtime.nodeStates.get(nodeId);
      const initialIndex = getConfigValue(node, "initialIndex");
      const fallback = typeof initialIndex === "number" ? Math.trunc(initialIndex) : 0;
      const index = state?.forIndex ?? fallback;
      result = intValue([index]);
      break;
    }
    case "flow/doN": {
      const state = runtime.nodeStates.get(nodeId);
      const count = state?.doNCount ?? 0;
      result = intValue([count]);
      break;
    }
    case "flow/multiGate": {
      const state = runtime.nodeStates.get(nodeId);
      const lastIndex = state?.multiGateLastIndex ?? -1;
      result = intValue([lastIndex]);
      break;
    }
    case "flow/setDelay": {
      const state = runtime.nodeStates.get(nodeId);
      if (socket === "lastDelay") {
        result = { type: "ref", data: [state?.lastDelayRef ?? ""] };
      } else {
        result = intValue([state?.lastDelayIndex ?? -1]);
      }
      break;
    }
    case "flow/throttle": {
      const state = runtime.nodeStates.get(nodeId);
      const remaining = state?.throttleRemaining ?? Number.NaN;
      result = floatValue([remaining]);
      break;
    }
    case "flow/waitAll": {
      const state = runtime.nodeStates.get(nodeId);
      const inputFlows = Math.trunc((getConfigValue(node, "inputFlows") as number) ?? 0);
      const remaining = state?.remainingInputs ?? inputFlows;
      result = intValue([remaining]);
      break;
    }
    default: {
      // Unsupported operation (see normalizeGraph): the value is the
      // type-default of the declared output socket's type.
      const declared = runtime.graph.declarations[node.declaration]?.outputValueSockets?.[socket];
      const signature = declared ? runtime.graph.types[declared.type]?.signature : undefined;
      if (signature) {
        result = defaultValue(signature);
      }
      break;
    }
  }

  const existing = getOutputCached(runtime, nodeId, socket);
  if (existing) {
    result = existing;
  }
  setOutput(runtime, nodeId, socket, result);
  return result;
}

function getInput(runtime: RuntimeGraph, nodeId: number, socket: string, stack: EvalDepth): Value {
  const node = runtime.graph.nodes[nodeId];
  const entry = getNodeValue(runtime.graph, node, socket);
  if (!entry) {
    return defaultValue("float");
  }
  if ("node" in entry) {
    return evaluateValue(runtime, entry.node, entry.socket, stack);
  }
  return entry;
}

function getInputOptional(runtime: RuntimeGraph, nodeId: number, socket: string, stack: EvalDepth): Value | null {
  const node = runtime.graph.nodes[nodeId];
  const entry = getNodeValue(runtime.graph, node, socket);
  if (!entry) {
    return null;
  }
  if ("node" in entry) {
    return evaluateValue(runtime, entry.node, entry.socket, stack);
  }
  return entry;
}

// Template substitution. A pointer without template parameters (`params`
// empty, the common case) resolves to itself: resolvePointerTemplate would
// split it on "/" and join it back unchanged.
function resolveTemplate(pointer: string, params: readonly unknown[], inputs: Record<string, number | string>): string | null {
  return params.length === 0 ? pointer : resolvePointerTemplate(pointer, inputs);
}

function nodeHasStaticMatrix(node: any): boolean {
  return Array.isArray(node?.matrix) && node.matrix.length === 16;
}

function computeNodeLocalMatrix(node: any): number[] {
  if (Array.isArray(node?.matrix) && node.matrix.length === 16) {
    return node.matrix.map((v: any) => Number(v));
  }
  const t = Array.isArray(node?.translation) ? node.translation : [0, 0, 0];
  const r = Array.isArray(node?.rotation) ? node.rotation : [0, 0, 0, 1];
  const s = Array.isArray(node?.scale) ? node.scale : [1, 1, 1];
  return mat4Compose(t, r, s);
}

function computeNodeGlobalMatrix(gltf: any, nodeIndex: number, cache: Map<number, number[]>): number[] {
  if (cache.has(nodeIndex)) {
    return cache.get(nodeIndex) ?? mat4Identity();
  }
  const node = gltf.nodes?.[nodeIndex];
  const local = computeNodeLocalMatrix(node);
  const parentIndex = typeof node?.parent === "number" ? node.parent : -1;
  if (parentIndex >= 0) {
    const parentGlobal = computeNodeGlobalMatrix(gltf, parentIndex, cache);
    const global = mat4Mul(parentGlobal, local);
    cache.set(nodeIndex, global);
    return global;
  }
  cache.set(nodeIndex, local);
  return local;
}

function getMeshTargetCount(mesh: any): number {
  const primitives = mesh?.primitives;
  if (!Array.isArray(primitives) || primitives.length === 0) {
    return 0;
  }
  const targets = primitives[0]?.targets;
  return Array.isArray(targets) ? targets.length : 0;
}

function findMeshNodeIndex(data: any, startIndex: number): number | null {
  const nodes = data.nodes;
  if (!Array.isArray(nodes) || startIndex < 0 || startIndex >= nodes.length) {
    return null;
  }
  const visited = new Set<number>();
  const queue: number[] = [startIndex];
  while (queue.length > 0) {
    const index = queue.shift();
    if (index === undefined || visited.has(index)) {
      continue;
    }
    visited.add(index);
    const node = nodes[index];
    if (node && typeof node.mesh === "number") {
      return index;
    }
    const children = Array.isArray(node?.children) ? node.children : [];
    for (const child of children) {
      if (Number.isFinite(child)) {
        queue.push(child);
      }
    }
  }
  return null;
}

function resolvePointerValue(data: any, pointer: string): { value: any; isValid: boolean } {
  // glTF 2.1 core Object Model pointers (kernel object-model-21.ts), gated on
  // asset.minVersion >= 2.1.
  const core21 = resolveCore21Pointer(data, pointer);
  if (core21) {
    return { value: core21.value, isValid: core21.isValid };
  }
  // Decoded tokens are a pure function of the pointer text: memoized, frozen,
  // read-only (kernel pointer-memo.ts).
  const tokens = decodedPointerTokens(pointer);
  let current: any = data;
  let nodeIndex: number | null = null;
  let meshIndex: number | null = null;
  const resolveWeightsLength = (nodeIdx: number | null, meshIdx: number | null) => {
    if (nodeIdx !== null) {
      const meshNodeIndex = findMeshNodeIndex(data, nodeIdx);
      const meshNode = meshNodeIndex !== null ? data.nodes?.[meshNodeIndex] : null;
      const mesh = meshNode && typeof meshNode.mesh === "number" ? data.meshes?.[meshNode.mesh] : null;
      if (!mesh) {
        return { value: 0, isValid: false };
      }
      const targetCount = getMeshTargetCount(mesh);
      if (Array.isArray(meshNode?.weights)) {
        return { value: meshNode.weights.length, isValid: true };
      }
      if (Array.isArray(mesh.weights)) {
        return { value: mesh.weights.length, isValid: true };
      }
      return { value: targetCount, isValid: true };
    }
    // `/meshes/{}/weights` is not an Object Model pointer for this extension
    // (only `/nodes/{}/weights`, which resolves through the node's mesh), so
    // `meshes/{}/weights.length` is invalid.
    void meshIdx;
    return { value: 0, isValid: false };
  };
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (current === undefined || current === null) {
      // ObjectModel.adoc: "All pointers named `*.length` return zero if the
      // corresponding array is not defined" -- this includes the array of an
      // extension object the asset does not carry at all
      // (`/extensions/KHR_lights_punctual/lights.length`).
      if (token.endsWith(".length") && i >= 2 && tokens[i - 2] === "extensions" && i === tokens.length - 1) {
        return { value: 0, isValid: true };
      }
      return { value: undefined, isValid: false };
    }
    if (token.endsWith(".length")) {
      const base = token.slice(0, -".length".length);
      if (base === "weights") {
        return resolveWeightsLength(nodeIndex, meshIndex);
      }
      // An absent array has length zero (ObjectModel.adoc): the pointer is
      // valid. A present non-array (not an Object Model array) stays invalid.
      if (!(base in current) || current[base] === undefined) {
        return { value: 0, isValid: typeof current === "object" && !Array.isArray(current) };
      }
      current = current[base];
      return { value: Array.isArray(current) ? current.length : 0, isValid: Array.isArray(current) };
    }
    if ((token === "matrix" || token === "globalMatrix") && nodeIndex !== null) {
      const cache = new Map<number, number[]>();
      const matrix = token === "matrix"
        ? computeNodeLocalMatrix(data.nodes?.[nodeIndex])
        : computeNodeGlobalMatrix(data, nodeIndex, cache);
      return { value: matrix, isValid: true };
    }
    if (token === "[]") {
      return { value: undefined, isValid: false };
    }
    // ObjectModel.adoc: a node with a static `matrix` has no TRS state of its
    // own. Its `translation` is always defined (the first three values of the
    // matrix's last column); `rotation` and `scale` are undefined because the
    // decomposition of a negative-scale matrix is ambiguous.
    if (nodeIndex !== null && current === data.nodes?.[nodeIndex] && nodeHasStaticMatrix(current)
      && (token === "translation" || token === "rotation" || token === "scale")) {
      if (token === "translation") {
        return { value: [current.matrix[12], current.matrix[13], current.matrix[14]].map(Number), isValid: true };
      }
      return { value: undefined, isValid: false };
    }
    // glTF Object Model: TRS properties have well-defined defaults when the
    // node omits them.
    if (nodeIndex !== null && current === data.nodes?.[nodeIndex] && current[token] === undefined) {
      if (token === "translation") {
        return { value: [0, 0, 0], isValid: true };
      }
      if (token === "rotation") {
        return { value: [0, 0, 0, 1], isValid: true };
      }
      if (token === "scale") {
        return { value: [1, 1, 1], isValid: true };
      }
    }
    if (token === "weights") {
      const nextToken = tokens[i + 1];
      const hasIndex = nextToken !== undefined && !Number.isNaN(Number(nextToken));
      if (!hasIndex) {
        return { value: undefined, isValid: false };
      }
      if (nodeIndex !== null) {
        const meshNodeIndex = findMeshNodeIndex(data, nodeIndex);
        const meshNode = meshNodeIndex !== null ? data.nodes?.[meshNodeIndex] : null;
        const mesh = meshNode && typeof meshNode.mesh === "number" ? data.meshes?.[meshNode.mesh] : null;
        if (!mesh) {
          return { value: undefined, isValid: false };
        }
        const targetCount = getMeshTargetCount(mesh);
        if (Array.isArray(meshNode?.weights)) {
          current = meshNode.weights;
          continue;
        }
        if (Array.isArray(mesh.weights)) {
          current = mesh.weights;
          continue;
        }
        if (targetCount > 0) {
          current = new Array(targetCount).fill(0.5);
          continue;
        }
        return { value: undefined, isValid: false };
      }
      // `/meshes/{}/weights/N` is not a pointer of this extension (see
      // resolveWeightsLength): invalid.
      if (meshIndex !== null) {
        return { value: undefined, isValid: false };
      }
    }
    const index = Number(token);
    if (!Number.isNaN(index) && Array.isArray(current)) {
      if (index < 0 || index >= current.length) {
        return { value: undefined, isValid: false };
      }
      current = current[index];
      if (current && current === data.nodes?.[index]) {
        nodeIndex = index;
      }
      if (current && current === data.meshes?.[index]) {
        meshIndex = index;
      }
    } else {
      current = current[token];
      if (token === "nodes" && Array.isArray(current)) {
        // Next numeric token refers to a node index.
      }
      if (token === "meshes" && Array.isArray(current)) {
        // Next numeric token refers to a mesh index.
      }
    }
  }
  return { value: current, isValid: current !== undefined };
}

function setPointerValue(data: any, pointer: string, value: any): boolean {
  // Decoded tokens are a pure function of the pointer text: memoized, frozen,
  // read-only (kernel pointer-memo.ts).
  const tokens = decodedPointerTokens(pointer);
  let current: any = data;
  let parent: any = null;
  let parentKey: string | number | null = null;
  let nodeIndex: number | null = null;
  let meshIndex: number | null = null;
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    const isLast = i === tokens.length - 1;
    if (token.endsWith(".length")) {
      return false;
    }
    if (token === "globalMatrix") {
      return false;
    }
    if (token === "matrix" && isLast && nodeIndex !== null) {
      data.nodes[nodeIndex].matrix = value;
      return true;
    }
    // A node with a static `matrix` keeps it as its transform state: writing
    // its translation updates the matrix's last column, rotation / scale are
    // undefined pointers (ObjectModel.adoc) and cannot be written.
    if (isLast && nodeIndex !== null && current === data.nodes?.[nodeIndex] && nodeHasStaticMatrix(current)
      && (token === "translation" || token === "rotation" || token === "scale")) {
      if (token !== "translation" || !Array.isArray(value) || value.length !== 3) {
        return false;
      }
      const next = current.matrix.map(Number);
      next[12] = value[0];
      next[13] = value[1];
      next[14] = value[2];
      current.matrix = next;
      return true;
    }
    const nextToken = tokens[i + 1];
    const nextIsIndex = nextToken !== undefined && !Number.isNaN(Number(nextToken));
    if (token === "weights") {
      if (!nextIsIndex) {
        return false;
      }
      if (nodeIndex !== null) {
        const meshNodeIndex = findMeshNodeIndex(data, nodeIndex);
        const meshNode = meshNodeIndex !== null ? data.nodes?.[meshNodeIndex] : null;
        const mesh = meshNode && typeof meshNode.mesh === "number" ? data.meshes?.[meshNode.mesh] : null;
        if (!mesh) {
          return false;
        }
        const targetCount = getMeshTargetCount(mesh);
        if (targetCount === 0) {
          return false;
        }
        if (!Array.isArray(meshNode.weights)) {
          if (Array.isArray(mesh.weights)) {
            meshNode.weights = [...mesh.weights];
          } else {
            meshNode.weights = new Array(targetCount).fill(0.5);
          }
        }
        if (Array.isArray(meshNode.weights)) {
          const nextWeights = new Array(targetCount);
          for (let j = 0; j < targetCount; j += 1) {
            const item = meshNode.weights[j];
            const num = Number(item);
            nextWeights[j] = Number.isFinite(num) ? num : 0;
          }
          meshNode.weights = nextWeights;
        }
        current = meshNode.weights;
        continue;
      }
      if (meshIndex !== null) {
        const mesh = data.meshes?.[meshIndex];
        if (!mesh) {
          return false;
        }
        const targetCount = getMeshTargetCount(mesh);
        if (targetCount === 0) {
          return false;
        }
        if (!Array.isArray(mesh.weights)) {
          mesh.weights = new Array(targetCount).fill(0.5);
        }
        if (Array.isArray(mesh.weights)) {
          const nextWeights = new Array(targetCount);
          for (let j = 0; j < targetCount; j += 1) {
            const item = mesh.weights[j];
            const num = Number(item);
            nextWeights[j] = Number.isFinite(num) ? num : 0;
          }
          mesh.weights = nextWeights;
        }
        current = mesh.weights;
        continue;
      }
      return false;
    }
    const index = Number(token);
    if (!Number.isNaN(index)) {
      if (!Array.isArray(current)) {
        const next: any[] = [];
        if (parent !== null && parentKey !== null) {
          parent[parentKey] = next;
        }
        current = next;
      }
      if (isLast) {
        current[index] = value;
      } else {
        current[index] = current[index] ?? {};
        parent = current;
        parentKey = index;
        current = current[index];
        if (current === data.nodes?.[index]) {
          nodeIndex = index;
        }
        if (current === data.meshes?.[index]) {
          meshIndex = index;
        }
      }
    } else {
      if (isLast) {
        current[token] = value;
      } else {
        current[token] = current[token] ?? (nextIsIndex ? [] : {});
        parent = current;
        parentKey = token;
        current = current[token];
        if (token === "nodes" && Array.isArray(current)) {
          // Next numeric token refers to a node index.
        }
        if (token === "meshes" && Array.isArray(current)) {
          // Next numeric token refers to a mesh index.
        }
      }
    }
  }
  return true;
}

// Boolean pointer-value contract (F4; see also packages/runtime/README.md's
// "Pointer value contracts" section): a real JS `true`/`false` always
// matches a "bool"-signature pointer. A bare numeric `0`/`1` is ALSO
// tolerated here — some graphs wire a numerically-typed literal/value
// (declared with an "int"/"float" type index in the graph's own type table)
// straight into a bool-typed pointer/set's "value" socket — but tolerating
// it here is only half the contract: handlePointerSet always normalizes a
// tolerated 0/1 to a real boolean (`Boolean(value)`) before it reaches
// setPointerValue or the host-facing onPointerSet callback, so a
// SceneAdapter/EngineLike host can assume `typeof value === "boolean"`
// there — see this function's own callers and coerceBoolLikeForWrite below
// for the pointer/interpolate-driven write path's equivalent normalization.
function pointerValueMatchesType(value: any, signature: ValueType): boolean {
  if (signature === "bool") {
    return typeof value === "boolean" || value === 0 || value === 1;
  }
  if (signature === "int") {
    return typeof value === "number" && Number.isFinite(value) && Number.isInteger(value);
  }
  if (signature === "float") {
    return typeof value === "number" && Number.isFinite(value);
  }
  if (signature === "float2") {
    return Array.isArray(value) && value.length === 2 && value.every((v) => typeof v === "number" && Number.isFinite(v));
  }
  if (signature === "float3") {
    return Array.isArray(value) && value.length === 3 && value.every((v) => typeof v === "number" && Number.isFinite(v));
  }
  if (signature === "float4") {
    return Array.isArray(value) && value.length === 4 && value.every((v) => typeof v === "number" && Number.isFinite(v));
  }
  if (signature === "float4x4") {
    return Array.isArray(value) && value.length === 16 && value.every((v) => typeof v === "number" && Number.isFinite(v));
  }
  return false;
}

// Extensions this runtime implements; used by the asset/extensions/{name}/enabled
// capability pointer (KHR_interactivity §4.2.1).
const SUPPORTED_EXTENSIONS = new Set([
  "KHR_interactivity",
  "KHR_node_visibility",
  "KHR_node_selectability",
  "KHR_node_hoverability",
  "KHR_animation_pointer",
  "KHR_lights_punctual"
]);

// Runtime limits reported through /extensions/KHR_interactivity/limits/* (§4.2.2).
const RUNTIME_LIMITS: Record<string, number> = {
  maxActiveAnimations: 32,
  maxActiveDelays: 64,
  maxActivePropertyInterpolations: 64,
  maxActiveVariableInterpolations: 64
};

function resolveVirtualPointer(runtime: RuntimeGraph, resolved: string, signature: ValueType): { value: Value; isValid: boolean } | null {
  // Host-fed virtual pointers: active camera pose.
  const camera = readActiveCameraPointer(
    { position: runtime.activeCameraPosition, rotation: runtime.activeCameraRotation, projection: runtime.activeCameraProjection },
    resolved
  );
  if (camera) {
    // Always valid (NaN components when the host provides no camera / a
    // different projection kind); only a type mismatch is invalid.
    if (signature !== camera.type) {
      return { value: defaultValue(signature), isValid: false };
    }
    return { value: { type: camera.type, data: camera.value }, isValid: true };
  }
  if (resolved === "/extensions/KHR_interactivity/asset/majorVersion"
    || resolved === "/extensions/KHR_interactivity/asset/minorVersion") {
    if (signature !== "int") {
      return { value: defaultValue(signature), isValid: false };
    }
    // Engine-supported glTF version for this asset: min(asset.version, 2.1)
    // per the spec (KHR_interactivity "Asset Capabilities").
    const version = assetCapabilityVersion(runtime.gltf);
    return { value: intValue([resolved.endsWith("majorVersion") ? version.major : version.minor]), isValid: true };
  }
  const extMatch = resolved.match(/^\/extensions\/KHR_interactivity\/asset\/extensions\/([^/]+)\/enabled$/);
  if (extMatch) {
    if (signature !== "bool") {
      return { value: defaultValue(signature), isValid: false };
    }
    const used: string[] = Array.isArray(runtime.gltf?.extensionsUsed) ? runtime.gltf.extensionsUsed : [];
    const name = extMatch[1];
    const enabled = SUPPORTED_EXTENSIONS.has(name) && (name === "KHR_interactivity" || used.includes(name));
    // Spec "Asset Capabilities": a virtual `asset/extensions/<name>` object
    // exists only for extensions that are listed in `extensionsUsed` AND
    // supported; for any other name the pointer does not resolve (isValid
    // false, value = type-default false) -- it is NOT a valid `false`.
    if (!enabled) {
      return { value: defaultValue("bool"), isValid: false };
    }
    return { value: boolValue([true]), isValid: true };
  }
  const limitMatch = resolved.match(/^\/extensions\/KHR_interactivity\/limits\/([^/]+)$/);
  if (limitMatch) {
    const limit = RUNTIME_LIMITS[limitMatch[1]];
    if (limit === undefined || signature !== "int") {
      return { value: defaultValue(signature), isValid: false };
    }
    return { value: intValue([limit]), isValid: true };
  }
  const animMatch = resolved.match(/^\/animations\/(\d+)\/extensions\/KHR_interactivity\/(isPlaying|minTime|maxTime|playhead|virtualPlayhead)$/);
  if (animMatch) {
    const index = Number(animMatch[1]);
    const prop = animMatch[2];
    const animation = runtime.gltf?.animations?.[index];
    if (!animation) {
      return { value: defaultValue(signature), isValid: false };
    }
    if (prop === "isPlaying") {
      if (signature !== "bool") {
        return { value: defaultValue(signature), isValid: false };
      }
      const playing = runtime.scheduler.isAnimationPlaying(index);
      return { value: boolValue([playing]), isValid: true };
    }
    if (signature !== "float") {
      return { value: defaultValue(signature), isValid: false };
    }
    if (prop === "minTime" || prop === "maxTime") {
      const range = getAnimationTimeRange(runtime, index);
      return { value: floatValue([prop === "minTime" ? range.min : range.max]), isValid: true };
    }
    const state = runtime.animationRuntimes.get(index) ?? { playhead: 0, virtualPlayhead: 0 };
    return { value: floatValue([prop === "playhead" ? state.playhead : state.virtualPlayhead]), isValid: true };
  }
  return null;
}

// Properties whose value is an index into a sibling top-level collection; a
// ref-typed pointer/get on such a property yields a reference to that object.
const REF_COLLECTIONS: Record<string, string> = {
  mesh: "meshes",
  camera: "cameras",
  skin: "skins",
  material: "materials",
  scene: "scenes",
  node: "nodes",
  children: "nodes",
  parent: "nodes",
  nodes: "nodes",
  joints: "nodes",
  skeleton: "nodes",
  animations: "animations",
  meshes: "meshes",
  cameras: "cameras",
  skins: "skins",
  materials: "materials",
  scenes: "scenes",
  lights: "lights"
};

function resolvePointerRef(data: any, resolved: string): { value: Value; isValid: boolean } {
  const tokens = decodedPointerTokens(resolved);
  if (tokens.length === 0) {
    return { value: defaultValue("ref"), isValid: false };
  }
  const last = tokens[tokens.length - 1];
  const isIndex = /^\d+$/.test(last);
  const propToken = isIndex ? tokens[tokens.length - 2] : last;
  const collection = REF_COLLECTIONS[propToken];
  if (!collection) {
    return { value: defaultValue("ref"), isValid: false };
  }
  const parentTokens = tokens.slice(0, isIndex ? -2 : -1);
  let current: any = data;
  for (const token of parentTokens) {
    if (current === undefined || current === null) {
      return { value: defaultValue("ref"), isValid: false };
    }
    current = current[token];
  }
  if (current === undefined || current === null) {
    return { value: defaultValue("ref"), isValid: false };
  }
  const raw = isIndex ? current[propToken]?.[Number(last)] : current[propToken];
  // A pointer addressing a collection element directly (e.g. /animations/0)
  // is a reference to that element itself.
  if (isIndex && raw !== undefined && raw !== null && typeof raw === "object") {
    return { value: { type: "ref", data: [`/${tokens.join("/")}`] }, isValid: true };
  }
  if (typeof raw !== "number") {
    return { value: { type: "ref", data: [""] }, isValid: true };
  }
  return { value: { type: "ref", data: [`/${collection}/${raw}`] }, isValid: true };
}

function toRefResult(result: { value: string; isValid: boolean }): { value: Value; isValid: boolean } {
  return { value: { type: "ref", data: [result.value] }, isValid: result.isValid };
}

function parseAnimationRef(runtime: RuntimeGraph, input: Value): number | null {
  if (input.type !== "ref") {
    return null;
  }
  const match = String(input.data[0] ?? "").match(/^\/animations\/(\d+)$/);
  if (!match) {
    return null;
  }
  const index = Number(match[1]);
  return runtime.gltf?.animations?.[index] ? index : null;
}

function handlePointerInterpolate(runtime: RuntimeGraph, nodeId: number, stack: EvalDepth): boolean {
  const node = runtime.graph.nodes[nodeId];
  const pointer = getConfigValue(node, "pointer") as string | undefined;
  if (!pointer) {
    return false;
  }
  const typeIndex = getConfigValue(node, "type") as number | undefined;
  const signature = runtime.graph.types[typeIndex ?? 2]?.signature ?? "float";
  const inputs: Record<string, number | string> = {};
  const params = pointerTemplateParams(pointer);
  for (const param of params) {
    const input = getInput(runtime, nodeId, param.name, stack);
    if (param.kind === "ref") {
      const ref = input.type === "ref" ? String(input.data[0] ?? "") : "";
      if (!ref) {
        return false;
      }
      inputs[param.name] = ref;
      continue;
    }
    const raw = valueToNumberArray(input)[0] ?? 0;
    if (!Number.isFinite(raw) || raw < 0) {
      return false;
    }
    inputs[param.name] = Math.trunc(raw);
  }
  const resolved = resolveTemplate(pointer, params, inputs);
  if (resolved === null) {
    return false;
  }
  const { value: current, isValid } = resolvePointerValue(runtime.gltf, resolved);
  if (
    !isValid ||
    !pointerValueMatchesType(current, signature) ||
    isReadOnlyPointer(resolved) ||
    !canWritePointer(resolved, signature, (p) => resolvePointerValue(runtime.gltf, p), runtime.gltf, runtime.objectModelExtensions)
  ) {
    return false;
  }
  const duration = valueToNumberArray(getInput(runtime, nodeId, "duration", stack))[0] ?? 0;
  const p1 = valueToNumberArray(getInput(runtime, nodeId, "p1", stack));
  const p2 = valueToNumberArray(getInput(runtime, nodeId, "p2", stack));
  if (!isValidInterpolation(duration, p1, p2)) {
    return false;
  }
  const target = valueToNumberArray(getInput(runtime, nodeId, "value", stack));
  const startValue = Array.isArray(current) ? current.map(Number) : [Number(current)];
  runtime.scheduler.addPointerInterp({
    pointer: resolved,
    duration,
    startValue,
    endValue: target,
    p1: [p1[0] ?? 0, p1[1] ?? 0],
    p2: [p2[0] ?? 0, p2[1] ?? 0],
    isQuaternion: startValue.length === 4 && target.length === 4 && /\/rotation$/.test(resolved),
    doneCont: flowCont(runtime, node.flows?.done)
  });
  return true;
}

function handlePointerGet(runtime: RuntimeGraph, nodeId: number, stack: EvalDepth) {
  const node = runtime.graph.nodes[nodeId];
  const pointer = getConfigValue(node, "pointer") as string | undefined;
  if (!pointer) {
    return { value: defaultValue("float"), isValid: false };
  }
  const typeIndex = getConfigValue(node, "type") as number | undefined;
  const signature = runtime.graph.types[typeIndex ?? 2]?.signature ?? "float";
  const params = pointerTemplateParams(pointer);
  const inputs: Record<string, number | string> = {};
  for (const param of params) {
    const input = getInput(runtime, nodeId, param.name, stack);
    if (param.kind === "ref") {
      const ref = input.type === "ref" ? String(input.data[0] ?? "") : "";
      if (!ref) {
        return { value: defaultValue(signature), isValid: false };
      }
      inputs[param.name] = ref;
      continue;
    }
    const raw = valueToNumberArray(input)[0] ?? 0;
    const value = Math.trunc(raw);
    if (!Number.isFinite(raw) || value < 0) {
      return { value: defaultValue(signature), isValid: false };
    }
    inputs[param.name] = value;
  }
  // Runtime reference validation pointers resolve against runtime state,
  // not the glTF asset (KHR_interactivity Delay/Event References).
  if (/^\/extensions\/KHR_interactivity\/delays\/\{[^}]+\}$/.test(pointer)) {
    const ref = String(Object.values(inputs)[0] ?? "");
    if (signature === "ref" && runtime.scheduler.isDelayActive(ref)) {
      return { value: { type: "ref", data: [ref] } as Value, isValid: true };
    }
    return { value: defaultValue(signature), isValid: false };
  }
  if (/^\/extensions\/KHR_interactivity\/events\/\{[^}]+\}$/.test(pointer)) {
    const ref = String(Object.values(inputs)[0] ?? "");
    if (signature === "ref" && ref.startsWith("event:")) {
      return { value: { type: "ref", data: [ref] } as Value, isValid: true };
    }
    return { value: defaultValue(signature), isValid: false };
  }
  const resolved = resolveTemplate(pointer, params, inputs);
  if (resolved === null) {
    return { value: defaultValue(signature), isValid: false };
  }
  const virtual = resolveVirtualPointer(runtime, resolved, signature);
  if (virtual) {
    return virtual;
  }
  const core21 = resolveCore21Pointer(runtime.gltf, resolved);
  if (core21) {
    if (!core21.isValid || core21.type !== signature) {
      return { value: defaultValue(signature), isValid: false };
    }
    if (core21.type === "ref") {
      return { value: { type: "ref", data: [String(core21.value)] } as Value, isValid: true };
    }
    const raw = Array.isArray(core21.value) ? core21.value : [core21.value];
    return { value: toValue(signature, raw as Array<number | boolean>), isValid: true };
  }
  const gate = gateObjectModelGet(runtime.gltf, resolved, signature, runtime.objectModelExtensions);
  if (gate === null) {
    return { value: defaultValue(signature), isValid: false };
  }
  if (signature === "ref") {
    return gate === "extras" ? resolvePointerRef(runtime.gltf, resolved) : toRefResult(resolveOmRef(runtime.gltf, resolved));
  }
  const { value, isValid } = resolvePointerValue(runtime.gltf, resolved);
  if (!isValid || !pointerValueMatchesType(value, signature)) {
    return { value: defaultValue(signature), isValid: false };
  }
  const normalizedValue = Array.isArray(value) ? value : [value];
  return { value: toValue(signature, normalizedValue.map((item) => item ?? 0)), isValid: true };
}

function handlePointerSet(runtime: RuntimeGraph, nodeId: number, stack: EvalDepth): boolean {
  const node = runtime.graph.nodes[nodeId];
  const pointer = getConfigValue(node, "pointer") as string | undefined;
  if (!pointer) {
    if (runtime.trace) {
      runtime.trace.push(-1000 - nodeId);
    }
    return false;
  }
  const valueInput = getInput(runtime, nodeId, "value", stack);
  const typeIndex = getConfigValue(node, "type") as number | undefined;
  const signature = runtime.graph.types[typeIndex ?? 2]?.signature ?? "float";
  const params = pointerTemplateParams(pointer);
  const inputs: Record<string, number | string> = {};
  for (const param of params) {
    const input = getInput(runtime, nodeId, param.name, stack);
    if (param.kind === "ref") {
      const ref = input.type === "ref" ? String(input.data[0] ?? "") : "";
      if (!ref) {
        if (runtime.trace) {
          runtime.trace.push(-2000 - nodeId);
        }
        return false;
      }
      inputs[param.name] = ref;
      continue;
    }
    const raw = valueToNumberArray(input)[0] ?? 0;
    const value = Math.trunc(raw);
    if (!Number.isFinite(raw) || value < 0) {
      if (runtime.trace) {
        runtime.trace.push(-2000 - nodeId);
      }
      return false;
    }
    inputs[param.name] = value;
  }
  const resolved = resolveTemplate(pointer, params, inputs);
  if (resolved === null) {
    if (runtime.trace) {
      runtime.trace.push(-2000 - nodeId);
    }
    return false;
  }
  const value = valueInput.data.length === 1 ? valueInput.data[0] : valueInput.data;
  if (!pointerValueMatchesType(value, signature)) {
    if (runtime.trace) {
      runtime.trace.push(-3000 - nodeId);
    }
    return false;
  }
  // Normalize a tolerated numeric 0/1 to a real boolean (see
  // pointerValueMatchesType's doc comment above) BEFORE it reaches the glTF
  // JSON tree or the host-facing onPointerSet callback — this is the actual
  // enforcement point of the "always a real boolean over the wire" half of
  // the bool pointer-value contract.
  const normalized = signature === "bool" ? Boolean(value) : value;
  // Spec pointer/set step 4: unresolvable target, Object Model type
  // mismatch, or immutable property => `err` (see kernel pointer-write.ts).
  if (!canWritePointer(resolved, signature, (p) => resolvePointerValue(runtime.gltf, p), runtime.gltf, runtime.objectModelExtensions)) {
    if (runtime.trace) {
      runtime.trace.push(-3000 - nodeId);
    }
    return false;
  }
  const ok = setPointerValue(runtime.gltf, resolved, normalized);
  if (ok) {
    // Spec pointer/set step 5: setting a pointer silently kills any
    // in-flight pointer/interpolate targeting the same EFFECTIVE (resolved)
    // JSON pointer — its done flow never fires. Keyed identically to
    // handlePointerInterpolate's addPointerInterp above (both use the
    // template-resolved `resolved` string), so a kill here actually hits
    // the matching table entry. This only fires from this graph-level op,
    // never from the scheduler's own interpolation tick writes (see
    // makeSchedulerEffects.setPointer below, which writes the object model
    // directly and bypasses this function entirely).
    runtime.scheduler.killPointerInterp(resolved);
    runtime.onPointerSet?.(resolved, normalized as number[] | boolean[] | number | boolean);
    runtime.onDirty?.();
  }
  if (!ok && runtime.trace) {
    runtime.trace.push(-4000 - nodeId);
  }
  return ok;
}

// pointer/interpolate's scheduled writes (see makeSchedulerEffects.setPointer
// below) go through the kernel scheduler's own numeric-only PointerInterp
// machinery, which has no notion of "bool" at all (it lerps a startValue/
// endValue number array over time) — so unlike handlePointerSet above, a
// scheduled write can't consult the pointer/interpolate node's own declared
// type by the time it fires. This coerces based on what's ALREADY at that
// pointer path instead: if the current JSON value there is a real boolean
// (or boolean array), the freshly-computed numeric value is treated as the
// same tolerated-0/1-standing-in-for-a-boolean case pointerValueMatchesType
// documents, and normalized the same way, before setPointerValue/
// onPointerSet ever see it. A pointer whose current value isn't boolean-
// shaped passes through unchanged (the overwhelmingly common case — TRS/
// weights/color/etc. interpolation).
function coerceBoolLikeForWrite(gltf: any, pointer: string, value: number | number[]): number[] | boolean[] | number | boolean {
  const { value: current, isValid } = resolvePointerValue(gltf, pointer);
  if (!isValid) {
    return value;
  }
  const toBool = (item: unknown) => Number(item) !== 0;
  if (typeof current === "boolean") {
    return toBool(Array.isArray(value) ? value[0] : value);
  }
  if (Array.isArray(current) && current.length > 0 && typeof current[0] === "boolean") {
    return (Array.isArray(value) ? value : [value]).map(toBool);
  }
  return value;
}

// Initial value (or type-default) of value socket `id` of custom event
// definition `eventIndex`; undefined when the definition has no such socket.
function eventSocketDefault(runtime: RuntimeGraph, eventIndex: number, id: string): Value | undefined {
  const def = runtime.graph.events?.[eventIndex]?.values?.[id];
  if (!def) {
    return undefined;
  }
  const signature = runtime.graph.types[def.type]?.signature;
  return signature ? toValue(signature, def.value) : undefined;
}

function getEventPayload(runtime: RuntimeGraph, node: GraphNode): EventPayload {
  const index = getConfigValue(node, "event") as number | undefined;
  if (index === undefined) {
    return {};
  }
  const payload = runtime.eventPayloads.get(index);
  if (payload) {
    return payload;
  }
  // Nothing sent yet: every declared socket carries its initial value/type-default.
  const values: Record<string, Value> = {};
  for (const id of Object.keys(runtime.graph.events?.[index]?.values ?? {})) {
    const def = eventSocketDefault(runtime, index, id);
    if (def) {
      values[id] = def;
    }
  }
  return withLegacyFields({ values });
}
function runFlow(runtime: RuntimeGraph, node: GraphNode, socket: string) {
  const flow = node.flows?.[socket];
  if (flow) {
    executeFlow(runtime, flow.node, flow.socket);
  }
}

// Wraps a NodeRef flow socket as a scheduler continuation (see FlowCont):
// a plain closure over executeFlow, so the kernel scheduler never needs to
// know what a "node" or "socket" is. Returns undefined when the flow isn't
// wired, matching every call site's existing optional-doneFlow handling.
function flowCont(runtime: RuntimeGraph, flow: NodeRef | undefined): FlowCont | undefined {
  return flow ? () => executeFlow(runtime, flow.node, flow.socket) : undefined;
}

function executeNodeFlow(runtime: RuntimeGraph, nodeId: number, socket: string | undefined, queue: Array<{ nodeId: number; socket: string }>) {
  socket ??= "in"; // belt and braces: queued continuations carry the link's `socket`, which may be omitted
  clearNodeOutputs(runtime);
  if (runtime.trace) {
    runtime.trace.push(nodeId);
  }
  const node = runtime.graph.nodes[nodeId];
  const op = runtime.graph.declarations[node.declaration]?.op ?? "";
  const stack: EvalDepth = 0; // every flow node starts with an empty cycle guard

  // Spec (L5412-L5415): a flow that targets an input flow socket the node does
  // not have does not activate the node. Event roots are activated by the
  // runtime itself (socket "in" is internal), every other flow op is checked
  // against the registry's input flow sockets.
  if (!isRootEventOp(op) && !acceptsInputFlow(op, node, socket)) {
    return;
  }

  switch (op) {
    case "event/onStart":
      runFlow(runtime, node, "out");
      break;
    case "event/send": {
      const eventIndex = getConfigValue(node, "event") as number | undefined;
      if (eventIndex !== undefined) {
        const payload: EventPayload = { values: {} };
        // Spec L4573-L4586: event/send has one input per value socket of the
        // event definition and ONLY those; an unwired one carries the initial
        // value / type-default, so every declared value is reset per activation.
        const defIds = Object.keys(runtime.graph.events?.[eventIndex]?.values ?? {});
        for (const id of defIds) {
          const sent = node.values?.[id] ? getInput(runtime, nodeId, id, stack) : eventSocketDefault(runtime, eventIndex, id);
          if (sent) {
            payload.values![id] = cloneValue(sent);
          }
        }
        withLegacyFields(payload);
        runtime.eventPayloads.set(eventIndex, payload);
        const eventRef = `event:custom:${eventIndex}`;
        runtime.stoppedEvents.delete(eventRef);
        const receivers = runtime.eventReceivers.get(eventIndex) ?? [];
        for (const receiverId of receivers) {
          if (runtime.stoppedEvents.has(eventRef)) {
            break;
          }
          executeFlow(runtime, receiverId, "in");
        }
        runtime.stoppedEvents.delete(eventRef);
        runtime.onEventSent?.(eventIndex, payload);
      }
      runFlow(runtime, node, "out");
      break;
    }
    case "event/receive":
      runFlow(runtime, node, "out");
      break;
    case "debug/log":
      runFlow(runtime, node, "out");
      break;
    case "flow/sequence": {
      if (socket !== "in") {
        break;
      }
      const flows = node.flows ?? {};
      const ordered = Object.keys(flows).sort();
      for (const key of ordered) {
        const flow = flows[key];
        executeFlow(runtime, flow.node, flow.socket);
      }
      break;
    }
    case "flow/branch": {
      if (socket !== "in") {
        break;
      }
      const condition = getInput(runtime, nodeId, "condition", stack);
      const cond = Boolean(valueToNumberArray(condition)[0]);
      runFlow(runtime, node, cond ? "true" : "false");
      break;
    }
    case "flow/switch": {
      if (socket !== "in") {
        break;
      }
      const selection = valueToNumberArray(getInput(runtime, nodeId, "selection", stack))[0] ?? 0;
      // Spec flow/switch: output flows exist only for configured `cases`.
      const key = `${selection}`;
      if (switchCases(node).has(selection) && node.flows?.[key]) {
        executeFlow(runtime, node.flows[key].node, node.flows[key].socket);
      } else if (node.flows?.default) {
        executeFlow(runtime, node.flows.default.node, node.flows.default.socket);
      }
      break;
    }
    case "flow/for": {
      if (socket !== "in") {
        break;
      }
      const initialIndex = getConfigValue(node, "initialIndex");
      const state = runtime.nodeStates.get(nodeId) ?? {};
      if (state.forIndex === undefined) {
        state.forIndex = typeof initialIndex === "number" ? Math.trunc(initialIndex) : 0;
      }
      const startIndex = Math.trunc(valueToNumberArray(getInput(runtime, nodeId, "startIndex", stack))[0] ?? 0);
      state.forIndex = startIndex;
      runtime.nodeStates.set(nodeId, state);
      const loopBody = node.flows?.loopBody;
      const completed = node.flows?.completed;
      let iterations = 0;
      while (iterations < 10000) {
        clearNodeOutputs(runtime);
        const endIndex = Math.trunc(valueToNumberArray(getInput(runtime, nodeId, "endIndex", stack))[0] ?? 0);
        if (state.forIndex >= endIndex) {
          break;
        }
        if (loopBody) {
          executeFlow(runtime, loopBody.node, loopBody.socket);
        }
        state.forIndex += 1;
        runtime.nodeStates.set(nodeId, state);
        iterations += 1;
      }
      if (completed) {
        queue.push({ nodeId: completed.node, socket: completed.socket });
      }
      break;
    }
    case "flow/doN": {
      const state = runtime.nodeStates.get(nodeId) ?? {};
      if (socket === "reset") {
        state.doNCount = 0;
        runtime.nodeStates.set(nodeId, state);
        break;
      }
      if (socket !== "in") {
        break;
      }
      const n = Math.trunc(valueToNumberArray(getInput(runtime, nodeId, "n", stack))[0] ?? 0);
      const decision = doNAdvance(state.doNCount ?? 0, n);
      state.doNCount = decision.count;
      runtime.nodeStates.set(nodeId, state);
      if (decision.fire) {
        runFlow(runtime, node, "out");
      }
      break;
    }
    case "flow/while": {
      if (socket !== "in") {
        break;
      }
      const loopBody = node.flows?.loopBody;
      const completed = node.flows?.completed;
      let iterations = 0;
      while (iterations < 10000) {
        clearNodeOutputs(runtime);
        const condition = Boolean(valueToNumberArray(getInput(runtime, nodeId, "condition", stack))[0]);
        if (!condition) {
          break;
        }
        if (loopBody) {
          executeFlow(runtime, loopBody.node, loopBody.socket);
        }
        iterations += 1;
      }
      if (completed) {
        queue.push({ nodeId: completed.node, socket: completed.socket });
      }
      break;
    }
    case "flow/multiGate": {
      const flows = node.flows ?? {};
      const outputs = Object.keys(flows).sort();
      const state = runtime.nodeStates.get(nodeId) ?? {};
      if (socket === "reset") {
        state.multiGateLastIndex = -1;
        state.multiGateUsed = new Array(outputs.length).fill(false);
        runtime.nodeStates.set(nodeId, state);
        break;
      }
      if (socket !== "in") {
        break;
      }
      if (outputs.length === 0) {
        break;
      }
      const isRandom = Boolean(getConfigValue(node, "isRandom"));
      const isLoop = Boolean(getConfigValue(node, "isLoop"));
      const decision = multiGateAdvance(state.multiGateUsed ?? [], outputs.length, isRandom, isLoop, (count) => {
        runtime.randomState = (1664525 * runtime.randomState + 1013904223) >>> 0;
        return runtime.randomState % count;
      });
      state.multiGateUsed = decision.used;
      if (decision.index >= 0) {
        state.multiGateLastIndex = decision.index;
      }
      runtime.nodeStates.set(nodeId, state);
      if (decision.index >= 0) {
        const key = outputs[decision.index];
        const flow = flows[key];
        if (flow) {
          executeFlow(runtime, flow.node, flow.socket);
        }
      }
      break;
    }
    case "flow/waitAll": {
      const inputFlows = Math.trunc((getConfigValue(node, "inputFlows") as number) ?? 0);
      const state = runtime.nodeStates.get(nodeId) ?? {};
      state.waitAllActivated = state.waitAllActivated ?? new Array(inputFlows).fill(false);
      if (socket === "reset") {
        state.waitAllActivated.fill(false);
        state.remainingInputs = inputFlows;
        runtime.nodeStates.set(nodeId, state);
        break;
      }
      const index = Number(socket);
      if (!Number.isFinite(index)) {
        break;
      }
      const decision = waitAllAdvance(state.waitAllActivated, state.remainingInputs, inputFlows, index);
      state.waitAllActivated = decision.activated;
      state.remainingInputs = decision.remaining;
      runtime.nodeStates.set(nodeId, state);
      if (decision.completed) {
        const flow = node.flows?.completed;
        if (flow) {
          executeFlow(runtime, flow.node, flow.socket);
        }
      } else {
        const flow = node.flows?.out;
        if (flow) {
          executeFlow(runtime, flow.node, flow.socket);
        }
      }
      break;
    }
    case "flow/setDelay": {
      const state = runtime.nodeStates.get(nodeId) ?? {};
      state.delayIds = state.delayIds ?? [];
      if (socket === "cancel") {
        for (const id of state.delayIds) {
          runtime.scheduler.cancelDelay(id);
          runtime.delayOwners.delete(id);
        }
        state.delayIds = [];
        state.lastDelayIndex = -1;
        state.lastDelayRef = "";
        runtime.nodeStates.set(nodeId, state);
        break;
      }
      if (socket !== "in") {
        break;
      }
      const duration = valueToNumberArray(getInput(runtime, nodeId, "duration", stack))[0] ?? 0;
      if (!Number.isFinite(duration) || duration < 0) {
        runFlow(runtime, node, "err");
        break;
      }
      // The id/ref is minted unconditionally (even with no "done" flow
      // wired) so lastDelayIndex/lastDelay output sockets stay populated,
      // matching the source interpreter; only a wired "done" flow actually
      // gets a scheduled table entry.
      const { id: delayId, ref: delayRef } = runtime.scheduler.allocateDelayId();
      state.lastDelayIndex = delayId;
      state.lastDelayRef = delayRef;
      state.delayIds.push(delayId);
      const doneFlow = node.flows?.done;
      if (doneFlow) {
        runtime.delayOwners.set(delayId, nodeId);
        runtime.scheduler.scheduleDelay(delayId, delayRef, duration, () => {
          const ownerState = runtime.nodeStates.get(nodeId);
          if (ownerState?.delayIds) {
            ownerState.delayIds = ownerState.delayIds.filter((id) => id !== delayId);
            runtime.nodeStates.set(nodeId, ownerState);
          }
          runtime.delayOwners.delete(delayId);
          executeFlow(runtime, doneFlow.node, doneFlow.socket);
        });
      }
      runtime.nodeStates.set(nodeId, state);
      runFlow(runtime, node, "out");
      break;
    }
    case "flow/cancelDelay": {
      if (socket !== "in") {
        break;
      }
      // Spec socket is "delay" (ref-typed); older assets used the int-typed
      // "delayIndex" socket, so keep it as a fallback.
      const delayInput = getInputOptional(runtime, nodeId, "delay", stack)
        ?? getInput(runtime, nodeId, "delayIndex", stack);
      let found;
      if (delayInput.type === "ref") {
        const ref = String(delayInput.data[0] ?? "");
        found = runtime.scheduler.findDelayByRef(ref);
      } else {
        const delayIndex = Math.trunc(valueToNumberArray(delayInput)[0] ?? -1);
        found = runtime.scheduler.findDelayById(delayIndex);
      }
      if (found) {
        runtime.scheduler.cancelDelay(found.id);
        const ownerNodeId = runtime.delayOwners.get(found.id);
        runtime.delayOwners.delete(found.id);
        if (ownerNodeId !== undefined) {
          const ownerState = runtime.nodeStates.get(ownerNodeId);
          if (ownerState?.delayIds) {
            ownerState.delayIds = ownerState.delayIds.filter((id) => id !== found.id);
            runtime.nodeStates.set(ownerNodeId, ownerState);
          }
        }
      }
      runFlow(runtime, node, "out");
      break;
    }
    case "event/stopPropagation": {
      if (socket !== "in") {
        break;
      }
      const stopImmediate = Boolean(valueToNumberArray(getInput(runtime, nodeId, "stopImmediate", stack))[0]);
      const eventInput = getInput(runtime, nodeId, "event", stack);
      const eventRef = eventInput.type === "ref" ? String(eventInput.data[0] ?? "") : "";
      // Spec L4504-L4547: either mode cancels propagation of the occurrence to
      // ancestor handlers (scene-graph bubbling for select/hover); stopImmediate
      // additionally cancels the not-yet-activated handlers of the same event.
      if (eventRef && !eventRef.startsWith("event:custom:")) {
        runtime.propagationStopped.add(eventRef);
      }
      if (stopImmediate && eventRef) {
        runtime.stoppedEvents.add(eventRef);
      }
      runFlow(runtime, node, "out");
      break;
    }
    case "animation/start": {
      if (socket !== "in") {
        break;
      }
      const animIndex = parseAnimationRef(runtime, getInput(runtime, nodeId, "animation", stack));
      const startTime = valueToNumberArray(getInput(runtime, nodeId, "startTime", stack))[0] ?? 0;
      const endTime = valueToNumberArray(getInput(runtime, nodeId, "endTime", stack))[0] ?? 0;
      const speed = valueToNumberArray(getInput(runtime, nodeId, "speed", stack))[0] ?? 1;
      if (
        animIndex === null
        || Number.isNaN(startTime) || !Number.isFinite(startTime)
        || Number.isNaN(endTime)
        || Number.isNaN(speed) || !Number.isFinite(speed) || speed <= 0
      ) {
        runFlow(runtime, node, "err");
        break;
      }
      runtime.scheduler.startAnimation({
        animationIndex: animIndex,
        startTime,
        endTime,
        speed,
        endCont: flowCont(runtime, node.flows?.done)
      });
      runFlow(runtime, node, "out");
      break;
    }
    case "animation/stop": {
      if (socket !== "in") {
        break;
      }
      const animIndex = parseAnimationRef(runtime, getInput(runtime, nodeId, "animation", stack));
      if (animIndex === null) {
        runFlow(runtime, node, "err");
        break;
      }
      runtime.scheduler.stopAnimation(animIndex);
      runFlow(runtime, node, "out");
      break;
    }
    case "animation/stopAt": {
      if (socket !== "in") {
        break;
      }
      const animIndex = parseAnimationRef(runtime, getInput(runtime, nodeId, "animation", stack));
      const stopTime = valueToNumberArray(getInput(runtime, nodeId, "stopTime", stack))[0] ?? 0;
      if (animIndex === null || Number.isNaN(stopTime)) {
        runFlow(runtime, node, "err");
        break;
      }
      runtime.scheduler.stopAnimationAt(animIndex, stopTime, flowCont(runtime, node.flows?.done));
      runFlow(runtime, node, "out");
      break;
    }
    case "pointer/interpolate": {
      if (socket !== "in") {
        break;
      }
      if (!handlePointerInterpolate(runtime, nodeId, stack)) {
        runFlow(runtime, node, "err");
        break;
      }
      runFlow(runtime, node, "out");
      break;
    }
    case "flow/throttle": {
      const state = runtime.nodeStates.get(nodeId) ?? {};
      if (socket === "reset") {
        state.throttleTime = undefined;
        state.throttleRemaining = Number.NaN;
        runtime.nodeStates.set(nodeId, state);
        break;
      }
      if (socket !== "in") {
        break;
      }
      const duration = valueToNumberArray(getInput(runtime, nodeId, "duration", stack))[0] ?? 0;
      if (!Number.isFinite(duration) || duration < 0) {
        runFlow(runtime, node, "err");
        break;
      }
      const decision = throttleAdvance(state.throttleTime, duration, runtime.scheduler.time);
      state.throttleTime = decision.lastTime;
      state.throttleRemaining = decision.remaining;
      runtime.nodeStates.set(nodeId, state);
      if (decision.fire) {
        runFlow(runtime, node, "out");
      }
      break;
    }
    case "pointer/set":
      if (handlePointerSet(runtime, nodeId, stack)) {
        runFlow(runtime, node, "out");
      } else {
        runFlow(runtime, node, "err");
      }
      break;
    case "variable/set": {
      const variables = getConfigValue(node, "variables");
      const indices = Array.isArray(variables) ? variables : [variables ?? 0];
      // Spec variable/set (L3754-L3760): evaluate ALL input values first,
      // then assign them, so `a = b, b = a` in one node swaps.
      const evaluated = indices.map((index) => {
        const resolvedIndex = toIndex(index);
        return { resolvedIndex, value: cloneValue(getInput(runtime, nodeId, String(resolvedIndex), stack)) };
      });
      for (const { resolvedIndex, value } of evaluated) {
        runtime.variables[resolvedIndex] = value;
        // Spec variable/set step 2a: setting a variable silently kills any
        // in-flight variable/interpolate targeting it — its done flow never
        // fires. This must only fire from THIS graph-level op, never from
        // the scheduler's own interpolation tick writes (see
        // makeSchedulerEffects.setVariable below, which writes
        // runtime.variables directly and bypasses this case entirely).
        runtime.scheduler.killVariableInterp(resolvedIndex);
      }
      runFlow(runtime, node, "out");
      break;
    }
    case "variable/interpolate": {
      const variableIndex = getConfigValue(node, "variable");
      const useSlerp = Boolean(getConfigValue(node, "useSlerp"));
      const duration = valueToNumberArray(getInput(runtime, nodeId, "duration", stack))[0] ?? 0;
      const value = getInput(runtime, nodeId, "value", stack);
      const p1 = valueToNumberArray(getInput(runtime, nodeId, "p1", stack));
      const p2 = valueToNumberArray(getInput(runtime, nodeId, "p2", stack));
      if (!isValidInterpolation(duration, p1, p2)) {
        runFlow(runtime, node, "err");
        break;
      }
      const index = toIndex(variableIndex);
      const startValue = cloneValue(runtime.variables[index] ?? defaultValue(value.type));
      const endValue = cloneValue(value);
      runtime.scheduler.addVariableInterp({
        variableIndex: index,
        duration,
        startValue,
        endValue,
        p1: [p1[0] ?? 0, p1[1] ?? 0],
        p2: [p2[0] ?? 0, p2[1] ?? 0],
        useSlerp,
        doneCont: flowCont(runtime, node.flows?.done)
      });
      runFlow(runtime, node, "out");
      break;
    }
    default:
      // Event roots (onTick, onSelect, ...) just forward to `out`. An
      // unsupported operation (op "") never activates its output flows (spec
      // L339-L346).
      if (isRootEventOp(op)) {
        runFlow(runtime, node, "out");
      }
      break;
  }
}

function isRootEventOp(op: string): boolean {
  return op === "event/receive" || (op.startsWith("event/on") && op !== "");
}

// True when `socket` names an input flow socket of the node's operation.
function acceptsInputFlow(op: string, node: GraphNode, socket: string): boolean {
  const spec = getOpSpec(op);
  if (!spec?.inputFlows) {
    return false;
  }
  if (spec.inputFlows.includes(socket)) {
    return true;
  }
  if (op === "flow/waitAll") {
    const count = Math.trunc((getConfigValue(node, "inputFlows") as number) ?? 0);
    return /^(0|[1-9]\d*)$/.test(socket) && Number(socket) < count;
  }
  return false;
}

export function executeFlow(runtime: RuntimeGraph, nodeId: number, socket = "in") {
  clearNodeOutputs(runtime);
  const queue: Array<{ nodeId: number; socket: string }> = [{ nodeId, socket }];
  while (queue.length > 0) {
    const item = queue.shift();
    if (!item) {
      break;
    }
    executeNodeFlow(runtime, item.nodeId, item.socket, queue);
  }
}

// Thin wrapper: the phase ordering (animation playback, pointer
// interpolations, variable interpolations, due delays, then per-tick
// handler activation with tick bookkeeping) now lives in the kernel
// scheduler (see @gltfi/kernel's scheduler.ts). Kept as a function — rather
// than inlining `runtime.scheduler.advance(delta)` at call sites — because
// host.ts and other embedders import and call it directly.
export function advanceTime(runtime: RuntimeGraph, delta: number) {
  runtime.scheduler.advance(delta);
}

export function compareValues(expected: Array<number | boolean>, actual: Value, type: ValueType, epsilon = 1e-4): boolean {
  if (type === "ref" || actual.type === "ref") {
    const data = actual.data as string[];
    return expected.every((item, index) => String(item) === String(data[index] ?? data[0] ?? ""));
  }
  if (type === "bool") {
    const data = actual.data as boolean[];
    return expected.every((item, index) => Boolean(item) === Boolean(data[index] ?? data[0]));
  }
  const data = valueToNumberArray(actual);
  return expected.every((item, index) => {
    const expectedValue = parseScalar(item as number | boolean | string);
    const actualValue = data[index] ?? data[0];
    if (typeof expectedValue === "number" && Number.isNaN(expectedValue)) {
      return Number.isNaN(actualValue);
    }
    if (expectedValue === Infinity || expectedValue === -Infinity) {
      return actualValue === expectedValue;
    }
      return Math.abs(Number(expectedValue) - actualValue) <= epsilon;
    });
}

function initialVariable(graph: Graph, index: number): Value {
  const variable = graph.variables[index];
  const signature = graph.types[variable.type]?.signature ?? "float";
  if (!Array.isArray(variable.value)) {
    return defaultValue(signature);
  }
  return toValue(signature, variable.value);
}

// event index -> indices of the event/receive nodes listening to it, ascending.
function indexEventReceivers(graph: Graph): Map<number, number[]> {
  const eventReceivers = new Map<number, number[]>();
  graph.nodes.forEach((node, index) => {
    const op = graph.declarations[node.declaration]?.op ?? "";
    if (op === "event/receive") {
      const eventIndex = getConfigValue(node, "event") as number | undefined;
      if (eventIndex !== undefined) {
        const list = eventReceivers.get(eventIndex) ?? [];
        list.push(index);
        eventReceivers.set(eventIndex, list);
      }
    }
  });
  return eventReceivers;
}

function listOnTickNodes(graph: Graph): number[] {
  const list: number[] = [];
  graph.nodes.forEach((node, index) => {
    if ((graph.declarations[node.declaration]?.op ?? "") === "event/onTick") {
      list.push(index);
    }
  });
  return list;
}

// Tells the runtime that `runtime.graph` was edited (or replaced): everything
// derived from the graph is rebuilt before this returns. The runtime cannot
// notice such an edit by itself, because a graph is plain objects and arrays.
// Required after every edit in static graph mode; in the default mode it is
// needed only for what is derived once in both modes (event/receive nodes, the
// value of an added variable). See docs/design/static-graph-mode.md.
//
// Run-time state is kept: variables that exist keep their current values (ones
// added at the end of graph.variables get their initial value), and node state,
// delays and interpolations stay attached to the node INDEX they belong to.
// Call it between ticks, not from inside a host callback of a running flow.
export function notifyGraphChanged(runtime: RuntimeGraph): void {
  const { graph } = runtime;
  // Everything that can throw (a malformed node) comes before the first change.
  const eventReceivers = indexEventReceivers(graph);
  const onTickNodes = runtime.onTickNodes ? listOnTickNodes(graph) : undefined;
  const added = graph.variables.slice(runtime.variables.length).map((_, i) => initialVariable(graph, runtime.variables.length + i));
  runtime.eventReceivers = eventReceivers;
  runtime.onTickNodes = onTickNodes;
  runtime.variables.push(...added);
}

export function createRuntime(
  inputGraph: Partial<Graph>,
  gltf: any,
  options: {
    onPointerSet?: RuntimeGraph["onPointerSet"];
    onDirty?: RuntimeGraph["onDirty"];
    // Optional binary buffer chunk (e.g. GLB BIN) enabling animation channel
    // sampling; without it, animation control ops still track playhead state
    // and fire done flows, but skip writing sampled TRS/weights values.
    binary?: Uint8Array | ArrayBuffer | null;
    // Resolved data of every glTF `buffers[i]` (index-aligned with the JSON
    // array): covers .gltf assets with `data:` URIs or external .bin files
    // that `binary` (GLB BIN = buffer 0) cannot. Build it with
    // resolveGltfBuffers / resolveEmbeddedBuffers (@gltfi/kernel, re-exported
    // from @gltfi/runtime). Missing entries fall back to `binary` for buffer 0.
    buffers?: ReadonlyArray<Uint8Array | ArrayBuffer | null | undefined> | null;
    // Initial host-fed active camera (otherwise the activeCamera pointers
    // read NaN until the host calls InteractivityRuntime.setActiveCamera).
    activeCamera?: ActiveCamera | null;
    // Validate `inputGraph` per the spec's Validation section and throw
    // InteractivityValidationError if invalid (default true).
    validate?: boolean;
    // Draft / vendor extension Object Model templates this runtime accepts
    // (rows or a prebuilt ObjectModelRegistry). Instance-scoped: without it
    // only the built-in table (plus anything registered into the kernel's
    // default registry) is valid. See object-model-table.ts.
    objectModelExtensions?: ObjectModelExtensions | null;
    // Static graph mode (default false). By default the graph is live: an
    // in-place edit of runtime.graph is seen by the next node or tick that
    // reads it. `true` is a promise by the host not to edit the graph
    // (nodes, declarations, types, events) without calling
    // notifyGraphChanged(runtime) afterwards; in exchange the runtime may work
    // from data it derived from the graph once. Behaviour is the same in both
    // modes as long as the promise is kept. See docs/design/static-graph-mode.md.
    staticGraph?: boolean;
  } = {}
): RuntimeGraph {
  if (options.validate !== false) {
    assertValidGraph(inputGraph);
  }
  // The normalized copy carries `[]` for absent arrays (illegal on the wire),
  // so mark it as validated for downstream consumers (e.g. importGraph).
  const graph = markGraphValidated(normalizeGraph(inputGraph));
  let glbBin: DataView | null = null;
  const binary = options.binary;
  if (binary instanceof ArrayBuffer) {
    glbBin = new DataView(binary);
  } else if (binary) {
    glbBin = new DataView(binary.buffer, binary.byteOffset, binary.byteLength);
  }
  // `runtime` is referenced by the scheduler effects below before it's
  // fully populated; that's fine; effects only run once the scheduler's
  // advance()/add*() methods are called, which is always after this
  // function returns. Built via an empty-object placeholder + Object.assign
  // (rather than a `let runtime: RuntimeGraph;` reassignment) so every
  // closure captures the same, single runtime object identity.
  const runtime = {} as RuntimeGraph;
  const scheduler = createScheduler<FlowCont>(makeSchedulerEffects(runtime));
  Object.assign(runtime, {
    graph,
    variables: graph.variables.map((_, index) => initialVariable(graph, index)),
    nodeStates: new Map(),
    eventPayloads: new Map(),
    pointerX: 0,
    pointerY: 0,
    activeCameraPosition: options.activeCamera ? [...options.activeCamera.position] : null,
    activeCameraRotation: options.activeCamera ? [...options.activeCamera.rotation] : null,
    activeCameraProjection: options.activeCamera?.projection ?? null,
    hoveredNodeIndex: -1,
    hoverPoint: [NaN, NaN, NaN],
    selectedNodeIndex: -1,
    selectionPoint: [NaN, NaN, NaN],
    selectionRayOrigin: [NaN, NaN, NaN],
    scheduler,
    delayOwners: new Map(),
    animationRuntimes: new Map(),
    gltf: prepareGltfData(gltf),
    glbBin,
    buffers: bufferViewsOf(options.buffers),
    objectModelExtensions: toObjectModelRegistry(options.objectModelExtensions),
    eventReceivers: indexEventReceivers(graph),
    onTickNodes: options.staticGraph ? listOnTickNodes(graph) : undefined,
    randomState: 123456789,
    stoppedEvents: new Set(),
    propagationStopped: new Set(),
    onPointerSet: options.onPointerSet,
    onDirty: options.onDirty
  } satisfies Omit<RuntimeGraph, "nodeOutputs">);
  installValueCache(runtime, new Map(), false);
  return runtime;
}

// Builds the SchedulerEffects the kernel scheduler drives: applying sampled
// animation channels, writing interpolated pointer/variable values, and
// resuming execution for a fired continuation. `runtime` is a forward
// reference (see createRuntime) — every function here is only ever invoked
// after createRuntime has fully populated it.
function makeSchedulerEffects(runtime: RuntimeGraph): SchedulerEffects<FlowCont> {
  return {
    fireFlow(cont) {
      cont();
    },
    applyAnimationSample(animationIndex, requestedTime) {
      applyAnimationAt(runtime, animationIndex, requestedTime);
    },
    setPointer(pointer, value) {
      // pointer/interpolate's own bool-pointer-write normalization — see
      // coerceBoolLikeForWrite's doc comment above for why this scheduled-
      // write path needs its own version of handlePointerSet's Boolean()
      // cast instead of sharing it directly.
      const normalized = coerceBoolLikeForWrite(runtime.gltf, pointer, value);
      if (setPointerValue(runtime.gltf, pointer, normalized)) {
        runtime.onPointerSet?.(pointer, normalized);
        runtime.onDirty?.();
      }
    },
    setVariable(variableIndex, value) {
      runtime.variables[variableIndex] = value;
    },
    onTickPhase() {
      // Static graph mode: the remembered nodes (the list as it was when the
      // phase began), in the order the scan below would visit them.
      const list = runtime.onTickNodes;
      if (list) {
        for (let i = 0; i < list.length; i += 1) {
          executeFlow(runtime, list[i]);
        }
        return;
      }
      runtime.graph.nodes.forEach((node, index) => {
        if ((runtime.graph.declarations[node.declaration]?.op ?? "") === "event/onTick") {
          executeFlow(runtime, index);
        }
      });
    }
  };
}

// Follows the official protocol from glTF-Test-Assets-Interactivity: run the
// whole graph once (all entry points fire together, as they would on load),
// tick the runtime for the asset-advertised expectedDuration, then judge each
// sub-test by the HasPassed boolean the graph computed itself. The expected
// value from the oracle JSON is reported only as a diagnostic. `buildRuntime`
// is invoked fresh for every `test` entry (matching the corpus protocol of
// isolated sub-tests) and is the seam where env-specific asset loading plugs
// in — see node.ts's evaluateTest for the file-based implementation.
export function evaluateGraphTests(buildRuntime: () => RuntimeGraph, testJson: TestJson): TestResult {
  const failures: string[] = [];
  for (const test of testJson.tests) {
    const runtime = buildRuntime();
    // Per the corpus protocol, the whole graph runs on load: every
    // event/onStart node activates, in JSON order (the oracle's entryPoints
    // list is only a subset useful for driving sub-tests individually).
    runtime.graph.nodes.forEach((graphNode, index) => {
      if ((runtime.graph.declarations[graphNode.declaration]?.op ?? "") === "event/onStart") {
        executeFlow(runtime, index);
      }
    });
    let duration = 0;
    for (const payload of runtime.eventPayloads.values()) {
      if (payload?.expectedDuration !== undefined && Number.isFinite(payload.expectedDuration)) {
        duration = Math.max(duration, payload.expectedDuration);
      }
    }
    for (const event of runtime.graph.events ?? []) {
      const d = Number((event as any)?.values?.expectedDuration?.value?.[0] ?? 0);
      if (Number.isFinite(d)) {
        duration = Math.max(duration, d);
      }
    }
    const deadline = duration + 0.25;
    const step = 1 / 60;
    while (runtime.scheduler.time < deadline) {
      advanceTime(runtime, step);
    }
    for (const subTest of test.subTests) {
      const passedVar = runtime.variables[subTest.successResultVarId];
      const passed = passedVar ? Boolean((passedVar.data as unknown[])[0]) : false;
      if (!passed) {
        const value = runtime.variables[subTest.resultVarId];
        failures.push(
          `${test.name} :: ${subTest.name} expected ${JSON.stringify(subTest.expectedResultValue)} got ${JSON.stringify(value?.data ?? null)}`
        );
      }
    }
  }
  return { ok: failures.length === 0, failures };
}
