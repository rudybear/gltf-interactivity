// The compiled-engine runtime surface, transcribed from
// packages/runtime-py/src/py/gltfi_runtime/engine.py (itself transcribed
// from packages/runtime-lib/src/engine.ts). One `Engine` instance plays both
// roles the TS/Lua backends split into two: a setup-time builder (called
// once from the generated module's `static void Build(Engine rt)`) and the
// harness-facing instance (Start()/Advance()/etc). The generated module's
// shape (see @gltfi/emit-cs) is:
//
//   namespace GltfiCompiled;
//   public static class Module
//   {
//       public sealed class Vars { ... typed properties over rt.GetVarX/SetVarX ... }
//       public static class Events { public const int Explode = 0; ... }
//       public static void Build(Engine rt)
//       {
//           rt.DeclareVar("int", 0); ...
//           rt.DeclareEvent(null, false, 0, 0.0, null); ...
//           var V = new Vars(rt);
//           var doN1 = new DoNState();
//           void Proc5() { ... }
//           void OnStart0() { ... }
//           rt.OnStart(OnStart0);
//       }
//   }
//
// Beyond the math/type/ref op surface (M.cs/KMath.cs/Numeric.cs), this hosts
// the async/stateful op runtime (flow/setDelay+cancelDelay, variable/
// interpolate, pointer/interpolate, animation/start+stop+stopAt, flow/doN+
// multiGate+waitAll+throttle) and event/stopPropagation dispatch — every one
// of these mirrors packages/runtime/src/interpreter.ts's per-op case exactly
// (via engine.py, this file's direct transcription oracle).
//
// Unlike Python's necessarily-dynamic single combined-signature dispatch
// (`ptr_get(pointer, args_or_type, t=None)` juggling which positional slot
// holds what), C#'s optional/named parameters give a strictly cleaner
// surface here: `PtrGet(pointer, type, args: null)` with `args` defaulting
// to an empty dict — no positional-shape sniffing needed anywhere in this
// file.
//
// Scope note: KHR_node_selectability/hoverability. The conformance corpus
// never exercises UserInteractions and this runtime has no pointer-input
// concept of its own, but a host CAN drive the handlers registered through
// rt.OnSelect/OnHoverIn/OnHoverOut via FireSelect/FireHoverIn/FireHoverOut
// (deepest-first bubbling along the node's ancestor chain). Bubbling honors
// spec event/stopPropagation (spec L4504-L4547): a handler that runs it
// (stopImmediate false OR true) stops bubbling to the next ancestor level;
// stopImmediate=true also skips the not-yet-run handlers of the same event.
// The compile-time `stopPropagation` flag of OnSelect is source-language
// sugar that keeps its old behavior (stop after the registering level).
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace GltfiRuntime;

// -- state-slot storage types (mirrors engine.py's plain-dict state-slot
// factories: do_n_state/multi_gate_state/wait_all_state/throttle_state/
// delay_state) --------------------------------------------------------------

public sealed class DoNState
{
    public double Count;
}

public sealed class MultiGateState
{
    public double LastIndex = -1.0;
    public bool[] Used = Array.Empty<bool>();
}

public sealed class WaitAllState
{
    public bool[] Activated = Array.Empty<bool>();
    public double? Remaining;
}

public sealed class ThrottleState
{
    public double? LastTime;
    public double Remaining = double.NaN;
}

public sealed class DelayState
{
    public int LastId = -1;
    public string LastRef = "";
    public List<int> Ids = new();
}

public readonly struct ThrottleResult
{
    public readonly bool Invalid;
    public readonly bool Fire;
    public ThrottleResult(bool invalid, bool fire)
    {
        Invalid = invalid;
        Fire = fire;
    }
}

// Custom event value socket declaration beyond the four standard ones
// (spec "Custom Events"): name, kernel type string ("int", "float2", ...) and
// the initial / type-default value, boxed like DeclareVar's `initial`.
public sealed class EventExtra
{
    public readonly string Name;
    public readonly string Type;
    public readonly object Initial;
    public EventExtra(string name, string type, object initial)
    {
        Name = name;
        Type = type;
        Initial = initial;
    }
}

public readonly struct EventPayload
{
    public readonly bool BoolParameter;
    public readonly int IntParameter;
    public readonly double FloatParameter;
    public readonly double ExpectedDuration;
    // Custom value sockets (payload slots 4+), in EventExtra declaration order.
    public readonly object[] Extras;

    public EventPayload(bool boolParameter, int intParameter, double floatParameter, double expectedDuration, params object[] extras)
    {
        BoolParameter = boolParameter;
        IntParameter = intParameter;
        FloatParameter = floatParameter;
        ExpectedDuration = expectedDuration;
        Extras = extras ?? Array.Empty<object>();
    }

    public bool ExtraBool(int k) => k < Extras.Length && Extras[k] is bool b && b;
    public int ExtraInt(int k) => k < Extras.Length ? (Extras[k] is int i ? i : unchecked((int)Convert.ToDouble(Extras[k]))) : 0;
    public double ExtraFloat(int k) => k < Extras.Length ? Convert.ToDouble(Extras[k]) : double.NaN;
    public string ExtraRef(int k) => k < Extras.Length ? (Extras[k] as string ?? "") : "";
    public double[] ExtraVec(int k) => k < Extras.Length && Extras[k] is double[] v ? v : Array.Empty<double>();
}

public readonly struct SentEvent
{
    public readonly int EventIndex;
    public readonly string? ExternalId;
    public readonly EventPayload Payload;
    public SentEvent(int eventIndex, string? externalId, EventPayload payload)
    {
        EventIndex = eventIndex;
        ExternalId = externalId;
        Payload = payload;
    }
}

// KHR_node_selectability/hoverability handler-param shapes (R4 #20-4 — see
// this file's own "Scope note" header: emitted, never fired). Mirrors
// emit-ts's onSelect/onHoverIn/onHoverOut `params` object field-for-field.
public readonly struct SelectParams
{
    public readonly string SelectedNode;
    public readonly int ControllerIndex;
    public readonly double[] SelectionPoint;
    public readonly double[] SelectionRayOrigin;
    public SelectParams(string selectedNode, int controllerIndex, double[] selectionPoint, double[] selectionRayOrigin)
    {
        SelectedNode = selectedNode;
        ControllerIndex = controllerIndex;
        SelectionPoint = selectionPoint;
        SelectionRayOrigin = selectionRayOrigin;
    }
}

public readonly struct HoverParams
{
    public readonly string HoveredNode;
    public readonly int ControllerIndex;
    public HoverParams(string hoveredNode, int controllerIndex)
    {
        HoveredNode = hoveredNode;
        ControllerIndex = controllerIndex;
    }
}

// DefaultBool/DefaultInt/DefaultFloat are nullable (unlike the doc's naive
// "always concrete" shape) so a value's mere DECLARED-ness on the source
// event survives round-tripping through @gltfi/emit-cs's generated
// `Build()` -> a Roslyn-parsed `Module.Events`/`DeclareEvent` call ->
// @gltfi/parse-cs -- see emit-cs's own `emitEventDecls` doc comment for the
// full rationale (mirrors @gltfi/emit-py's/@gltfi/emit-lua's own
// conditional-field emission for the exact same reason). Every READ site
// below (`EventPayloadOf`) already falls back to false/0/0.0 via `??`
// regardless of whether these are nullable or not, so this is purely an
// additive precision gain with no behavior change for a value that WAS
// declared.
internal sealed class EventDecl
{
    public string? ExternalId;
    public bool? DefaultBool;
    public int? DefaultInt;
    public double? DefaultFloat;
    public double? ExpectedDuration;
    public EventExtra[] Extras = Array.Empty<EventExtra>();
}

public sealed class Engine
{
    private static readonly IReadOnlyDictionary<string, object> EmptyArgs = new Dictionary<string, object>();
    private static readonly Regex AnimRefRe = new(@"^/animations/(\d+)$");

    private readonly List<string> _varTypes = new();
    private readonly List<object> _varRaw = new();
    private readonly List<EventDecl> _eventDecls = new();
    private readonly List<Action> _onStartHandlers = new();
    private readonly List<Action<double, double>> _onTickHandlers = new();
    private readonly List<List<Action<EventPayload>>> _onReceiveHandlers = new();
    private readonly List<SentEvent> _sentEvents = new();
    private readonly Dictionary<string, object> _eventOutRegisters = new();
    private readonly Dictionary<int, EventPayload> _lastPayloadByIndex = new();
    private readonly HashSet<string> _stoppedEvents = new();
    // Select/hover dispatch state (spec L4504-L4547 event/stopPropagation).
    private readonly Dictionary<int, List<(Action<SelectParams> Fn, bool StopPropagation)>> _selectHandlers = new();
    private readonly Dictionary<int, List<Action<HoverParams>>> _hoverInHandlers = new();
    private readonly Dictionary<int, List<Action<HoverParams>>> _hoverOutHandlers = new();
    private int _hoverIndex = -1;
    private string? _dispatchRef;
    private bool _dispatchStop;
    private bool _dispatchStopImmediate;
    private readonly Dictionary<int, DelayState> _delayOwners = new();
    private readonly Dictionary<int, (double Playhead, double VirtualPlayhead)> _animationPlayheads = new();

    private readonly JsonNode? _gltf;
    private readonly byte[]? _glbBin;
    private uint _randomState;
    private readonly PointerHost _pointerHost;
    private readonly Scheduler _scheduler;
    // Host callback fired after every pointer write (pointer/set, interpolate
    // ticks, animation samples); mirrors EngineOptions.onPointerSet in engine.ts.
    public Action<string, object>? OnPointerSetHook { get; set; }

    // Draft / vendor extension Object Model templates of THIS engine (see
    // Pointer.BuildOmExtensions); instance-scoped, no static state.
    private readonly IReadOnlyDictionary<string, Pointer.OmEntry> _omExtensions;

    public Engine(JsonNode? gltf, byte[]? glbBin, double seed = 123456789.0, IEnumerable<Pointer.OmExtensionRow>? objectModelExtensions = null)
    {
        _omExtensions = Pointer.BuildOmExtensions(objectModelExtensions);
        _gltf = gltf;
        _glbBin = glbBin;
        _randomState = unchecked((uint)(long)seed);

        _pointerHost = new PointerHost
        {
            Gltf = gltf,
            OmExtensions = _omExtensions,
            IsDelayActive = r => _scheduler.IsDelayActive(r),
            IsAnimationPlaying = i => _scheduler.IsAnimationPlaying(i),
            GetAnimationPlayhead = i => _animationPlayheads.TryGetValue(i, out var v) ? v : (0.0, 0.0),
            ActiveCameraPosition = null,
            ActiveCameraRotation = null,
            OnPointerSet = (p, v) => OnPointerSetHook?.Invoke(p, v),
            // Spec pointer/set step 5 (see Pointer.cs's PtrSet): killing any
            // in-flight pointer/interpolate targeting the same effective
            // pointer. PtrInterpPrepare's own scheduled tick writes go
            // through WritePointerRaw instead (the scheduler's SetPointer
            // effect below), never through here.
            KillPointerInterp = p => _scheduler.KillPointerInterp(p)
        };

        _scheduler = new Scheduler(new SchedulerEffects
        {
            FireFlow = cont => cont(),
            ApplyAnimationSample = ApplyAnimationSample,
            SetPointer = EffectSetPointer,
            SetVariable = EffectSetVariable,
            OnTickPhase = OnTickPhase
        });
    }

    // Host-fed active camera (spec "Active Camera State"); without one the
    // activeCamera pointers read NaN. Mirrors setActiveCamera in engine.ts.
    public void SetActiveCamera(double[]? position, double[]? rotation, ActiveCameraProjection? projection = null)
    {
        _pointerHost.ActiveCameraPosition = position;
        _pointerHost.ActiveCameraRotation = rotation;
        _pointerHost.ActiveCameraProjection = projection;
    }

    // kernel CONFORMANCE_ACTIVE_CAMERA: position [0,1,5], identity rotation,
    // perspective aspect 16/9, yfov 0.8, znear 0.1, zfar 100.
    public void SetConformanceActiveCamera() => SetActiveCamera(
        new[] { 0.0, 1.0, 5.0 }, new[] { 0.0, 0.0, 0.0, 1.0 },
        new ActiveCameraProjection("perspective", 16.0 / 9.0, 0.8, 0.1, 100.0));

    // -- internal effects ----------------------------------------------------

    private uint StepRandom()
    {
        _randomState = unchecked(1664525u * _randomState + 1013904223u);
        return _randomState;
    }

    private void ApplyAnimationSample(int animationIndex, double requestedTime)
    {
        var result = Animation.ApplyAnimationAt(_gltf, _glbBin, animationIndex, requestedTime,
            (pointer, value) => OnPointerSetHook?.Invoke(pointer, value), _omExtensions);
        if (result == null)
        {
            return;
        }
        _animationPlayheads[animationIndex] = (result.Value.T, requestedTime);
    }

    private void EffectSetPointer(string pointer, object value)
    {
        Pointer.WritePointerRaw(_gltf, pointer, value);
        OnPointerSetHook?.Invoke(pointer, value);
    }

    private void EffectSetVariable(int variableIndex, KernelValue value)
    {
        var t = variableIndex < _varTypes.Count ? _varTypes[variableIndex] : value.Type;
        _varRaw[variableIndex] = KernelValueToRaw(t, value);
    }

    private void OnTickPhase()
    {
        foreach (var handler in _onTickHandlers.ToArray())
        {
            var tst = _scheduler.TickCount == 0 ? 0.0 : _scheduler.Time;
            handler(tst, _scheduler.LastTickDelta);
        }
    }

    // -- raw <-> kernel value conversion --------------------------------------
    // KernelValue.Data always holds boxed `bool` (bool type), boxed `double`
    // (int/float/vector/matrix types — int raw storage is boxed CLR `int`,
    // converted to `double` here), or boxed `string` (ref type).

    private static KernelValue RawToKernelValue(string t, object raw)
    {
        switch (t)
        {
            case "bool":
                return new KernelValue("bool", new object[] { raw is bool b && b });
            case "ref":
                return new KernelValue("ref", new object[] { raw as string ?? "" });
            case "int":
                return new KernelValue("int", new object[] { raw is int i ? (double)i : 0.0 });
            case "float":
                return new KernelValue("float", new object[] { raw is double d ? d : 0.0 });
            default:
                var arr = raw as double[] ?? Array.Empty<double>();
                return new KernelValue(t, arr.Cast<object>().ToArray());
        }
    }

    private static object KernelValueToRaw(string t, KernelValue v)
    {
        switch (t)
        {
            case "bool":
                return v.Data.Length > 0 && v.Data[0] is bool b && b;
            case "ref":
                return v.Data.Length > 0 ? (v.Data[0] as string ?? "") : "";
            case "int":
                return v.Data.Length > 0 ? unchecked((int)Convert.ToDouble(v.Data[0])) : 0;
            case "float":
                return v.Data.Length > 0 ? Convert.ToDouble(v.Data[0]) : 0.0;
            default:
                return v.Data.Select(Convert.ToDouble).ToArray();
        }
    }

    // -- builder ("rt.*") API, called only from the generated Build() --------

    // `id` carries the source graph variable's original id through emitted
    // code (see @gltfi/emit-cs's emitVarDecls doc comment) — it has NO
    // execution semantics, so it's accepted and ignored here; the third
    // argument only exists so @gltfi/parse-cs can recover it from the call
    // site's own AST.
    public void DeclareVar(string type, object initial, string? id = null)
    {
        _varTypes.Add(type);
        _varRaw.Add(initial);
    }

    public void DeclareEvent(string? externalId, bool? defaultBool, int? defaultInt, double? defaultFloat, double? expectedDuration, params EventExtra[] extras)
    {
        _eventDecls.Add(new EventDecl
        {
            ExternalId = externalId,
            DefaultBool = defaultBool,
            DefaultInt = defaultInt,
            DefaultFloat = defaultFloat,
            ExpectedDuration = expectedDuration,
            Extras = extras ?? Array.Empty<EventExtra>()
        });
    }

    // Spec variable/set step 2a: every compiled variable/set lowers to one
    // of these typed setters and must kill any in-flight variable/interpolate
    // targeting this index — its done flow never fires. The scheduler's OWN
    // interpolation-tick writes go through EffectSetVariable instead
    // (straight to `_varRaw`, never through these setters), so they can
    // never self-kill.
    public int GetVarInt(int idx) => (int)_varRaw[idx];
    public void SetVarInt(int idx, int v) { _varRaw[idx] = v; _scheduler.KillVariableInterp(idx); }
    public double GetVarFloat(int idx) => (double)_varRaw[idx];
    public void SetVarFloat(int idx, double v) { _varRaw[idx] = v; _scheduler.KillVariableInterp(idx); }
    public bool GetVarBool(int idx) => (bool)_varRaw[idx];
    public void SetVarBool(int idx, bool v) { _varRaw[idx] = v; _scheduler.KillVariableInterp(idx); }
    public string GetVarRef(int idx) => (string)_varRaw[idx];
    public void SetVarRef(int idx, string v) { _varRaw[idx] = v; _scheduler.KillVariableInterp(idx); }
    public double[] GetVarVec(int idx) => (double[])_varRaw[idx];
    public void SetVarVec(int idx, double[] v) { _varRaw[idx] = v; _scheduler.KillVariableInterp(idx); }

    public void OnStart(Action fn) => _onStartHandlers.Add(fn);
    public void OnTick(Action<double, double> fn) => _onTickHandlers.Add(fn);

    public void OnReceive(int eventIndex, Action<EventPayload> fn)
    {
        while (_onReceiveHandlers.Count <= eventIndex)
        {
            _onReceiveHandlers.Add(new List<Action<EventPayload>>());
        }
        _onReceiveHandlers[eventIndex].Add(fn);
    }

    // KHR_node_selectability/hoverability handler registration; `nodeIndex`
    // is the node the handler's event/onSelect|onHoverIn|onHoverOut node was
    // configured with. Driven by FireSelect/FireHoverIn/FireHoverOut below.
    public void OnSelect(int nodeIndex, bool stopPropagation, Action<SelectParams> fn)
    {
        if (!_selectHandlers.TryGetValue(nodeIndex, out var list)) _selectHandlers[nodeIndex] = list = new();
        list.Add((fn, stopPropagation));
    }

    public void OnHoverIn(int nodeIndex, Action<HoverParams> fn)
    {
        if (!_hoverInHandlers.TryGetValue(nodeIndex, out var list)) _hoverInHandlers[nodeIndex] = list = new();
        list.Add(fn);
    }

    public void OnHoverOut(int nodeIndex, Action<HoverParams> fn)
    {
        if (!_hoverOutHandlers.TryGetValue(nodeIndex, out var list)) _hoverOutHandlers[nodeIndex] = list = new();
        list.Add(fn);
    }

    // Node ancestor chain, deepest first (nodeIndex itself, then its parent,
    // ...), from the gltf `nodes[].children` links.
    private List<int> AncestorChain(int nodeIndex)
    {
        var chain = new List<int>();
        var nodes = (_gltf as JsonObject)?["nodes"] as JsonArray;
        if (nodeIndex < 0 || nodes == null) return chain;
        var parents = new int[nodes.Count];
        Array.Fill(parents, -1);
        for (var i = 0; i < nodes.Count; i++)
        {
            if ((nodes[i] as JsonObject)?["children"] is JsonArray kids)
            {
                foreach (var c in kids)
                {
                    var ci = c?.GetValue<int>() ?? -1;
                    if (ci >= 0 && ci < parents.Length) parents[ci] = i;
                }
            }
        }
        var cur = nodeIndex;
        while (cur >= 0 && cur < parents.Length && chain.Count <= parents.Length)
        {
            chain.Add(cur);
            cur = parents[cur];
        }
        return chain;
    }

    // Runs `handlers` (one ancestor level) under the stopPropagation protocol.
    // Returns true when bubbling must stop after this level.
    private bool RunLevel<T>(string eventRef, IEnumerable<T> handlers, Action<T> invoke, Func<T, bool>? compileTimeStop = null)
    {
        _dispatchRef = eventRef;
        _dispatchStop = false;
        _dispatchStopImmediate = false;
        var stop = false;
        foreach (var h in handlers)
        {
            invoke(h);
            if (compileTimeStop != null && compileTimeStop(h)) stop = true;
            if (_dispatchStopImmediate) break; // skip remaining handlers of this event (spec L4504-L4547)
        }
        stop |= _dispatchStop;
        _dispatchRef = null;
        return stop;
    }

    public void FireSelect(int nodeIndex, double[] point, double[]? rayOrigin = null, int controllerIndex = 0)
    {
        if (nodeIndex < 0) return;
        var p = new SelectParams($"/nodes/{nodeIndex}", controllerIndex, (double[])point.Clone(),
            rayOrigin != null ? (double[])rayOrigin.Clone() : new[] { double.NaN, double.NaN, double.NaN });
        foreach (var target in AncestorChain(nodeIndex))
        {
            if (!_selectHandlers.TryGetValue(target, out var hs) || hs.Count == 0) continue;
            if (RunLevel("event:onSelect", hs.ToArray(), h => h.Fn(p), h => h.StopPropagation)) break;
        }
    }

    public void FireHoverIn(int nodeIndex, double[]? point = null, int controllerIndex = 0)
    {
        var previous = _hoverIndex;
        if (nodeIndex == previous) return;
        _hoverIndex = nodeIndex;
        var prevChain = AncestorChain(previous);
        var nextChain = AncestorChain(nodeIndex);
        if (previous >= 0)
        {
            var outP = new HoverParams($"/nodes/{previous}", controllerIndex);
            foreach (var target in prevChain)
            {
                if (nextChain.Contains(target)) continue;
                if (!_hoverOutHandlers.TryGetValue(target, out var hs)) continue;
                if (RunLevel("event:onHoverOut", hs.ToArray(), h => h(outP))) break;
            }
        }
        if (nodeIndex >= 0)
        {
            var inP = new HoverParams($"/nodes/{nodeIndex}", controllerIndex);
            foreach (var target in nextChain)
            {
                if (prevChain.Contains(target)) continue;
                if (!_hoverInHandlers.TryGetValue(target, out var hs)) continue;
                if (RunLevel("event:onHoverIn", hs.ToArray(), h => h(inP))) break;
            }
        }
    }

    public void FireHoverOut() => FireHoverIn(-1);

    private EventPayload DefaultPayload(int eventIndex)
    {
        var decl = eventIndex < _eventDecls.Count ? _eventDecls[eventIndex] : null;
        return new EventPayload(decl?.DefaultBool ?? false, decl?.DefaultInt ?? 0, decl?.DefaultFloat ?? 0.0, decl?.ExpectedDuration ?? 0.0,
            (decl?.Extras ?? Array.Empty<EventExtra>()).Select(x => x.Initial is double[] v ? (object)v.ToArray() : x.Initial).ToArray());
    }

    // `payload` omitted (null) sends the event's own declared defaults —
    // mirrors emit-cs's emitEvent, which omits the argument entirely when
    // every payload value is a compile-time constant matching those
    // defaults (see @gltfi/emit-cs's matchesEventDefaults).
    public void Send(int eventIndex, EventPayload? payload = null)
    {
        var decl = eventIndex < _eventDecls.Count ? _eventDecls[eventIndex] : null;
        var p = payload ?? DefaultPayload(eventIndex);
        _sentEvents.Add(new SentEvent(eventIndex, decl?.ExternalId, p));
        _lastPayloadByIndex[eventIndex] = p;
        var eventRef = $"event:custom:{eventIndex}";
        _stoppedEvents.Remove(eventRef);
        if (eventIndex < _onReceiveHandlers.Count)
        {
            foreach (var handler in _onReceiveHandlers[eventIndex].ToArray())
            {
                if (_stoppedEvents.Contains(eventRef))
                {
                    break;
                }
                handler(p);
            }
        }
        _stoppedEvents.Remove(eventRef);
    }

    public void Log(string template, object[]? args = null)
    {
        // debug/log has no effect on pass/fail; intentionally a no-op.
    }

    public void StopPropagation(string eventRef, bool stopImmediate)
    {
        // Select/hover dispatch in progress (spec L4504-L4547): any
        // stopImmediate value stops bubbling to ancestor levels;
        // stopImmediate=true also skips this event's remaining handlers.
        if (_dispatchRef != null && eventRef == _dispatchRef)
        {
            _dispatchStop = true;
            _dispatchStopImmediate |= stopImmediate;
            return;
        }
        if (stopImmediate && !string.IsNullOrEmpty(eventRef))
        {
            _stoppedEvents.Add(eventRef);
        }
    }

    public void EventOut(int nodeKey, string socket, object value) => _eventOutRegisters[$"{nodeKey}:{socket}"] = value;

    public object? EventOutRead(int nodeKey, string socket) => _eventOutRegisters.TryGetValue($"{nodeKey}:{socket}", out var v) ? v : null;

    public EventPayload EventPayloadOf(int eventIndex) => _lastPayloadByIndex.TryGetValue(eventIndex, out var p) ? p : DefaultPayload(eventIndex);

    public double TickTime() => _scheduler.TickCount == 0 ? 0.0 : _scheduler.Time;
    public double TickDelta() => _scheduler.LastTickDelta;

    // NOTE: divisor is 2^32-1 (0xFFFFFFFF), matching engine.py's/the TS
    // oracle's own `state / 4294967295` exactly (NOT 2^32) — verified
    // against runtime-py's own harness.test.ts LCG-parity assertion.
    public double Random() => StepRandom() / 4294967295.0;

    public PtrResult PtrGet(string pointer, string type, IReadOnlyDictionary<string, object>? args = null) =>
        Pointer.PtrGet(_pointerHost, pointer, args ?? EmptyArgs, type);

    public bool PtrSet(string pointer, string type, object value, IReadOnlyDictionary<string, object>? args = null) =>
        Pointer.PtrSet(_pointerHost, pointer, args ?? EmptyArgs, type, value);

    // -- async ops (flow/setDelay, variable/interpolate, pointer/interpolate,
    // animation/start|stop|stopAt) --------------------------------------------

    public bool SetDelay(DelayState slot, double duration, Action? done)
    {
        if (double.IsNaN(duration) || double.IsInfinity(duration) || duration < 0)
        {
            return false;
        }
        var handle = _scheduler.AllocateDelayId();
        slot.LastId = handle.Id;
        slot.LastRef = handle.Ref;
        slot.Ids.Add(handle.Id);
        _delayOwners[handle.Id] = slot;
        if (done != null)
        {
            var hid = handle.Id;
            void OnFire()
            {
                slot.Ids.RemoveAll(x => x == hid);
                _delayOwners.Remove(hid);
                done();
            }
            _scheduler.ScheduleDelay(handle.Id, handle.Ref, duration, OnFire);
        }
        return true;
    }

    public void CancelDelay(string reference)
    {
        if (string.IsNullOrEmpty(reference))
        {
            return;
        }
        var found = _scheduler.FindDelayByRef(reference);
        if (found == null)
        {
            return;
        }
        _scheduler.CancelDelay(found.Id);
        if (_delayOwners.Remove(found.Id, out var owner))
        {
            owner.Ids.RemoveAll(x => x == found.Id);
        }
    }

    public void CancelDelaySlot(DelayState slot)
    {
        foreach (var id in slot.Ids)
        {
            _scheduler.CancelDelay(id);
            _delayOwners.Remove(id);
        }
        slot.Ids = new List<int>();
        slot.LastId = -1;
        slot.LastRef = "";
    }

    private static bool FiniteArr(double[] arr)
    {
        foreach (var x in arr)
        {
            if (double.IsNaN(x) || double.IsInfinity(x))
            {
                return false;
            }
        }
        return true;
    }

    private static bool IsFiniteRaw(object value)
    {
        return value switch
        {
            double[] arr => FiniteArr(arr),
            double d => !double.IsNaN(d) && !double.IsInfinity(d),
            _ => true
        };
    }

    // kernel scheduler.ts isValidInterpolation: duration finite and >= 0,
    // every p1/p2 component finite, X components within [0, 1].
    private static bool IsValidInterpolation(double duration, double[] p1, double[] p2)
    {
        if (double.IsNaN(duration) || double.IsInfinity(duration) || duration < 0)
        {
            return false;
        }
        foreach (var p in new[] { p1, p2 })
        {
            if (!FiniteArr(p))
            {
                return false;
            }
            var x = p.Length > 0 ? p[0] : 0;
            if (x < 0 || x > 1)
            {
                return false;
            }
        }
        return true;
    }

    public bool VarInterp(int varId, object value, double duration, double[] p1, double[] p2, bool useSlerp, Action? done)
    {
        var t = varId < _varTypes.Count ? _varTypes[varId] : "float";
        var endKernel = RawToKernelValue(t, value);
        // Spec variable/interpolate: a non-finite TARGET value is not an error.
        var isValid = IsValidInterpolation(duration, p1, p2);
        if (!isValid)
        {
            return false;
        }
        var startKernel = RawToKernelValue(t, _varRaw[varId]);
        _scheduler.AddVariableInterp(new VariableInterpEntry
        {
            VariableIndex = varId,
            Duration = duration,
            StartValue = startKernel,
            EndValue = endKernel,
            P1 = new[] { p1.Length > 0 ? p1[0] : 0, p1.Length > 1 ? p1[1] : 0 },
            P2 = new[] { p2.Length > 0 ? p2[0] : 0, p2.Length > 1 ? p2[1] : 0 },
            UseSlerp = useSlerp,
            DoneCont = done
        });
        return true;
    }

    public bool PtrInterp(string pointer, string type, object value, double duration, double[] p1, double[] p2, Action? done, IReadOnlyDictionary<string, object>? args = null)
    {
        var prep = Pointer.PtrInterpPrepare(_pointerHost, pointer, args ?? EmptyArgs, type);
        if (prep == null)
        {
            return false;
        }
        if (!IsValidInterpolation(duration, p1, p2))
        {
            return false;
        }
        var p10 = p1.Length > 0 ? p1[0] : 0;
        var p20 = p2.Length > 0 ? p2[0] : 0;
        double[] target = value switch
        {
            double[] arr => arr,
            double d => new[] { d },
            bool b => new[] { b ? 1.0 : 0.0 },
            _ => new double[] { 0.0 }
        };
        var resolved = prep.Value.Resolved;
        _scheduler.AddPointerInterp(new PointerInterpEntry
        {
            Pointer = resolved,
            Duration = duration,
            StartValue = prep.Value.StartValue,
            EndValue = target,
            P1 = new[] { p10, p1.Length > 1 ? p1[1] : 0 },
            P2 = new[] { p20, p2.Length > 1 ? p2[1] : 0 },
            IsQuaternion = prep.Value.StartValue.Length == 4 && target.Length == 4 && resolved.EndsWith("/rotation"),
            DoneCont = done
        });
        return true;
    }

    private int? ParseAnimationRef(string? reference)
    {
        if (reference == null)
        {
            return null;
        }
        var m = AnimRefRe.Match(reference);
        if (!m.Success)
        {
            return null;
        }
        var index = int.Parse(m.Groups[1].Value);
        var animations = (_gltf as JsonObject)?["animations"] as JsonArray;
        if (animations != null && index >= 0 && index < animations.Count && animations[index] != null)
        {
            return index;
        }
        return null;
    }

    public bool AnimStart(string animationRef, double startTime, double endTime, double speed, Action? done)
    {
        var index = ParseAnimationRef(animationRef);
        if (index == null || double.IsNaN(startTime) || double.IsInfinity(startTime) || double.IsNaN(endTime) ||
            double.IsNaN(speed) || double.IsInfinity(speed) || speed <= 0)
        {
            return false;
        }
        _scheduler.StartAnimation(new AnimationEntry
        {
            AnimationIndex = index.Value,
            StartTime = startTime,
            EndTime = endTime,
            StopTime = endTime,
            Speed = speed,
            EntryCreation = _scheduler.Time,
            EndCont = done
        });
        return true;
    }

    public bool AnimStop(string animationRef)
    {
        var index = ParseAnimationRef(animationRef);
        if (index == null)
        {
            return false;
        }
        _scheduler.StopAnimation(index.Value);
        return true;
    }

    // Mirrors engine.py's anim_stop_at exactly: the underlying
    // Scheduler.StopAnimationAt's own found/not-found result is discarded —
    // this reports `true` unconditionally once index/stopTime validate,
    // even if no matching animation entry currently exists.
    public bool AnimStopAt(string animationRef, double stopTime, Action? done)
    {
        var index = ParseAnimationRef(animationRef);
        if (index == null || double.IsNaN(stopTime))
        {
            return false;
        }
        _scheduler.StopAnimationAt(index.Value, stopTime, done);
        return true;
    }

    // -- stateful ops (flow/doN, flow/multiGate, flow/waitAll, flow/throttle) -

    public bool DoN(DoNState slot, double n)
    {
        var (fire, count) = State.DoNAdvance(slot.Count, Numeric.SafeTrunc(n));
        slot.Count = count;
        return fire;
    }

    public int MultiGate(MultiGateState slot, int outputCount, bool isRandom, bool isLoop)
    {
        int RandomIndex(int count) => count <= 0 ? 0 : (int)(StepRandom() % (uint)count);
        var (used, index) = State.MultiGateAdvance(slot.Used, outputCount, isRandom, isLoop, RandomIndex);
        slot.Used = used;
        if (index >= 0)
        {
            slot.LastIndex = index;
        }
        return index;
    }

    public bool WaitAll(WaitAllState slot, int inputFlows, int index)
    {
        var (activated, remaining, completed) = State.WaitAllAdvance(slot.Activated, slot.Remaining, inputFlows, index);
        slot.Activated = activated;
        slot.Remaining = remaining;
        return completed;
    }

    public ThrottleResult Throttle(ThrottleState slot, double duration)
    {
        if (double.IsNaN(duration) || double.IsInfinity(duration) || duration < 0)
        {
            return new ThrottleResult(true, false);
        }
        var (fire, lastTime, remaining) = State.ThrottleAdvance(slot.LastTime, duration, _scheduler.Time);
        slot.LastTime = lastTime;
        slot.Remaining = remaining;
        return new ThrottleResult(false, fire);
    }

    // -- instance (harness-facing) API ----------------------------------------

    public void Start()
    {
        foreach (var handler in _onStartHandlers.ToArray())
        {
            handler();
        }
    }

    public void Advance(double dt) => _scheduler.Advance(dt);

    public KernelValue GetVariableByIndex(int index) => RawToKernelValue(index < _varTypes.Count ? _varTypes[index] : "float", _varRaw[index]);

    public int VariableCount => _varTypes.Count;

    public IReadOnlyList<SentEvent> SentEvents => _sentEvents;

    public double Time => _scheduler.Time;

    public IReadOnlyList<double?> EventDefaults => _eventDecls.Select(d => d.ExpectedDuration).ToList();
}
