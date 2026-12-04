// Parity spot-checks for the pure-Lua KHR_interactivity runtime (src/lua/
// *.lua, exported as source text via lua-sources.ts — see that file's own
// header). Each check loads the full runtime-lua source into a fresh
// wasmoon Lua state and calls into it exactly the way
// packages/conformance/src/run-compiled-lua.ts does (a synchronous
// `LuaEngine.doStringSync` load, then plain-primitive function calls via
// `lua.global.get`) — these are NOT full conformance runs (that's
// conf:lua's job), just fast, targeted checks on the numeric-semantics
// corners the task called out as gotchas: int32 wrap, ctz/popcnt edges, the
// math/random LCG sequence, and NaN comparisons — plus one small
// end-to-end engine smoke test exercising rt.vars/rt.onStart/rt.setVar/
// rt.ptrGet/rt.ptrSet against a tiny synthetic glTF document.
import { describe, expect, it, beforeAll, afterEach } from "vitest";
import { LuaEngine, LuaFactory, type LuaWasm } from "wasmoon";
import { LUA_RUNTIME_SOURCE } from "../src/lua-sources.js";

let cmodule: LuaWasm;
const openEngines: LuaEngine[] = [];

beforeAll(async () => {
  const factory = new LuaFactory();
  cmodule = await factory.getLuaModule();
});

afterEach(() => {
  for (const lua of openEngines.splice(0)) {
    lua.global.close();
  }
});

function freshLua(): LuaEngine {
  const lua = new LuaEngine(cmodule);
  openEngines.push(lua);
  lua.doStringSync(LUA_RUNTIME_SOURCE);
  return lua;
}

describe("m.lua numeric-semantics parity", () => {
  it("wraps int32 arithmetic the same way ECMAScript's `x | 0` does", () => {
    const lua = freshLua();
    expect(lua.doStringSync("return m.toInt32(2147483648)")).toBe(-2147483648);
    expect(lua.doStringSync("return m.toInt32(-2147483649)")).toBe(2147483647);
    expect(lua.doStringSync("return m.toInt32(0/0)")).toBe(0);
    expect(lua.doStringSync("return m.toInt32(1/0)")).toBe(0);
    expect(lua.doStringSync("return m.addInt(2147483647, 1)")).toBe(-2147483648);
    expect(lua.doStringSync("return m.mulInt(65536, 65536)")).toBe(0);
    expect(lua.doStringSync("return m.divInt(5, 0)")).toBe(0);
    expect(lua.doStringSync("return m.remInt(5, 0)")).toBe(0);
  });

  it("matches JS's masked/sign-extending shift semantics (lsl/asr), not Lua's native 64-bit logical shift", () => {
    const lua = freshLua();
    // JS: (20 << 32) === 20 (shift count masked to 5 bits: 32 & 31 === 0).
    expect(lua.doStringSync("return m.lsl(20, 32)")).toBe(20);
    expect(lua.doStringSync("return m.lsl(20, 33)")).toBe(40);
    // JS: -7 >> 1 === -4 (arithmetic/sign-propagating shift).
    expect(lua.doStringSync("return m.asr(-7, 1)")).toBe(-4);
    expect(lua.doStringSync("return m.asr(-8, 1)")).toBe(-4);
  });

  it("matches ctz(0)=32 and unsigned popcnt exactly", () => {
    const lua = freshLua();
    expect(lua.doStringSync("return m.ctz(0)")).toBe(32);
    expect(lua.doStringSync("return m.ctz(8)")).toBe(3);
    expect(lua.doStringSync("return m.clz(1)")).toBe(31);
    expect(lua.doStringSync("return m.popcnt(-1)")).toBe(32);
    expect(lua.doStringSync("return m.popcnt(7)")).toBe(3);
  });

  it("propagates NaN through comparisons the same way JS does (NaN never equals anything, including itself)", () => {
    const lua = freshLua();
    expect(lua.doStringSync("return m.eq(0/0, 0/0)")).toBe(false);
    expect(lua.doStringSync("return m.isNaN(0/0)")).toBe(true);
    expect(lua.doStringSync("return m.eq({0/0, 1.0}, {0/0, 1.0})")).toBe(false);
  });

  it("draws the exact same LCG sequence as the TS oracle's default seed", () => {
    const lua = freshLua();
    lua.doStringSync("RS = 123456789\nfunction STEP() RS = (1664525 * RS + 1013904223) % 4294967296 return RS end");
    const step = lua.global.get("STEP") as () => number;
    const luaSeq = [step(), step(), step(), step(), step()];

    let jsState = 123456789;
    const jsSeq: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      jsState = (1664525 * jsState + 1013904223) >>> 0;
      jsSeq.push(jsState);
    }
    expect(luaSeq).toEqual(jsSeq);
  });
});

describe("spec-exact math ops (KHR_interactivity Specification.adoc)", () => {
  const num = (lua: ReturnType<typeof freshLua>, code: string): number => lua.doStringSync(code) as number;

  it("transform is (vector, matrix), dimension-matched, column-major, no implicit w (L1652-L1683)", () => {
    const lua = freshLua();
    expect(num(lua, "return m.transform({1, 1}, {1, 2, 3, 4})[1]")).toBe(4);
    expect(num(lua, "return m.transform({1, 1}, {1, 2, 3, 4})[2]")).toBe(6);
    expect(num(lua, "return m.transform({1, 2, 3}, {1,0,0, 0,2,0, 0,0,3})[3]")).toBe(9);
    const t = "{1,0,0,0, 0,1,0,0, 0,0,1,0, 5,6,7,1}";
    expect(num(lua, `return m.transform({0, 0, 0, 1}, ${t})[3]`)).toBe(7);
    expect(num(lua, `return m.transform({0, 0, 0, 0}, ${t})[3]`)).toBe(0);
    expect(num(lua, `return #m.transform({1, 2, 3}, {1,0,0, 0,1,0, 0,0,1})`)).toBe(3);
  });

  it("mix is component-wise with c of the same length as a and b (L803)", () => {
    const lua = freshLua();
    expect(num(lua, "return m.mix({0, 10}, {10, 20}, {0.5, 0})[1]")).toBe(5);
    expect(num(lua, "return m.mix({0, 10}, {10, 20}, {0.5, 0})[2]")).toBe(10);
    expect(num(lua, "return m.mix(0, 10, 0.25)")).toBe(2.5);
    expect(lua.doStringSync("local r = m.mix({0, 0}, {1, 1}, {0/0, 0}) return r[1] ~= r[1] and r[2] == 0")).toBe(true);
  });

  it("isNaN/isInf take a scalar float (L923-L952)", () => {
    const lua = freshLua();
    expect(lua.doStringSync("return m.isNaN(0/0)")).toBe(true);
    expect(lua.doStringSync("return m.isNaN(1.0)")).toBe(false);
    expect(lua.doStringSync("return m.isInf(1/0)")).toBe(true);
    expect(lua.doStringSync("return m.isInf(-1/0)")).toBe(true);
    expect(lua.doStringSync("return m.isInf(1.0)")).toBe(false);
  });

  it("length/normalize/dot accept scalar float (L1485-L1570)", () => {
    const lua = freshLua();
    expect(num(lua, "return m.length(-3.0)")).toBe(3);
    expect(num(lua, "return m.dot(2.0, 4.0)")).toBe(8);
    expect(num(lua, "return m.normalize(-4.0).value")).toBe(-1);
    expect(lua.doStringSync("return m.normalize(-4.0).isValid")).toBe(true);
    expect(lua.doStringSync("return m.normalize(0.0).isValid")).toBe(false);
    expect(num(lua, "return m.normalize({3, 4}).value[2]")).toBeCloseTo(0.8, 12);
  });

  it("matDecompose returns translation/rotation/scale only (L1884)", () => {
    const lua = freshLua();
    expect(lua.doStringSync("local r = m.matDecompose({1,0,0,0, 0,1,0,0, 0,0,1,0, 1,2,3,1}) return r.isValid == nil and r.translation[3] == 3")).toBe(true);
    expect(lua.doStringSync("local z = {} for i = 1, 16 do z[i] = 0 end local r = m.matDecompose(z) return r.isValid == nil and r.rotation[4] == 1")).toBe(true);
  });

  it("slerp: float2 signed-angle rotation, float3 quaternion rotation (L1684-L1748)", () => {
    const lua = freshLua();
    const h = Math.SQRT1_2 * 1.5;
    expect(num(lua, "return m.slerp({1, 0}, {0, 2}, 0.5)[1]")).toBeCloseTo(h, 6);
    expect(num(lua, "return m.slerp({1, 0}, {0, 2}, 0.5)[2]")).toBeCloseTo(h, 6);
    expect(num(lua, "return m.slerp({1, 0}, {0, -1}, 0.5)[2]")).toBeCloseTo(-Math.SQRT1_2, 6);
    expect(num(lua, "return m.slerp({1, 0, 0}, {0, 2, 0}, 0.5)[1]")).toBeCloseTo(h, 6);
    expect(num(lua, "return m.slerp({1, 0, 0}, {0, 2, 0}, 0.5)[2]")).toBeCloseTo(h, 6);
    expect(num(lua, "return m.slerp({1, 0, 0}, {0, 2, 0}, 0.5)[3]")).toBeCloseTo(0, 6);
    expect(num(lua, "return m.slerp({0, 0, 0}, {2, 4, 6}, 0.5)[3]")).toBe(3);
    expect(num(lua, "return m.length(m.slerp({1, 0, 0}, {-1, 0, 0}, 0.5))")).toBeCloseTo(1, 6);
  });
});

describe("engine.lua end-to-end smoke test", () => {
  it("runs a hand-written setup function against a synthetic glTF document (rt.vars/onStart/setVar/ptrGet/ptrSet)", () => {
    const lua = freshLua();
    const gltf = { nodes: [{ translation: [0, 0, 0] }] };
    const gltfBytes = Buffer.from(JSON.stringify(gltf), "utf8");
    let literal = '"';
    for (const b of gltfBytes) literal += `\\${String(b).padStart(3, "0")}`;
    literal += '"';

    lua.doStringSync(`
      local MODULE_SETUP = function(rt)
        rt.vars({ { type = "float", initial = 0.0 } })
        rt.onStart(function()
          rt.setVar(0, 42.0)
          rt.ptrSet("/nodes/[nodeIndex]/translation", { nodeIndex = 0.0 }, "float3", { 1.0, 2.0, 3.0 })
        end)
      end
      local GLTF = json_decode(${literal})
      ENGINE = CreateEngine(MODULE_SETUP)({ gltf = GLTF, seed = 123456789.0 })
      function BRIDGE_START() ENGINE.start() end
      function BRIDGE_VAR() return ENGINE.getVariableByIndex(0).data[1] end
      function BRIDGE_TRANSLATION(j) return GLTF.nodes[1].translation[j + 1] end
    `);
    (lua.global.get("BRIDGE_START") as () => void)();
    expect((lua.global.get("BRIDGE_VAR") as () => number)()).toBe(42);
    const translation = lua.global.get("BRIDGE_TRANSLATION") as (j: number) => number;
    expect([translation(0), translation(1), translation(2)]).toEqual([1, 2, 3]);
  });
});

describe("engine.lua objectModelExtensions (instance-scoped extension Object Model templates)", () => {
  const SCRIPT = (withRows: boolean) => `
    local GLTF = { extensions = { KHR_audio_emitter = { emitters = { { gain = 1 } }, sources = { {} } } } }
    local ROWS = {
      { template = "/extensions/KHR_audio_emitter/sources/{}/playing", type = "bool", access = "rw", extension = "KHR_audio_emitter" },
      { template = "/extensions/KHR_audio_emitter/emitters/{}/gain", type = "float", access = "rw", extension = "KHR_audio_emitter" },
      { template = "/extensions/KHR_audio_emitter/emitters.length", type = "int", access = "ro", extension = "KHR_audio_emitter" },
    }
    OUT = {}
    local WRITES = {}
    WRITES_N = function() return #WRITES end
    local SETUP = function(rt)
      rt.onStart(function()
        OUT.playing = rt.ptrSet("/extensions/KHR_audio_emitter/sources/0/playing", {}, "bool", true)
        OUT.gain = rt.ptrSet("/extensions/KHR_audio_emitter/emitters/0/gain", {}, "float", 0.25)
        OUT.wrongType = rt.ptrSet("/extensions/KHR_audio_emitter/emitters/0/gain", {}, "float3", { 0.0, 0.0, 0.0 })
        OUT.lengthSet = rt.ptrSet("/extensions/KHR_audio_emitter/emitters.length", {}, "int", 4.0)
        OUT.unknown = rt.ptrSet("/extensions/KHR_audio_emitter/sources/0/unknown", {}, "bool", true)
        local g = rt.ptrGet("/extensions/KHR_audio_emitter/emitters/0/gain", {}, "float")
        OUT.gainValid = g.isValid
        OUT.gainValue = g.value
      end)
    end
    local e = CreateEngine(SETUP)({ gltf = GLTF, objectModelExtensions = ${withRows ? "ROWS" : "nil"}, onPointerSet = function(p) WRITES[#WRITES + 1] = p end })
    e.start()
  `;
  it("registered pointers get/set, type-check and honour read-only; unregistered stay invalid; no leak across engines", () => {
    const lua = freshLua();
    lua.doStringSync(SCRIPT(true));
    const read = (k: string) => lua.doStringSync(`return OUT.${k}`);
    expect([read("playing"), read("gain"), read("wrongType"), read("lengthSet"), read("unknown")]).toEqual([true, true, false, false, false]);
    expect(read("gainValid")).toBe(true);
    expect(read("gainValue")).toBe(0.25);
    expect(lua.doStringSync("return WRITES_N()")).toBe(2);
    // A second engine in the same Lua state without rows sees nothing registered.
    lua.doStringSync(SCRIPT(false));
    expect([read("playing"), read("gain"), read("gainValid")]).toEqual([false, false, false]);
    expect(lua.doStringSync("return WRITES_N()")).toBe(0);
    expect(() => lua.doStringSync(`ptr_buildOmExtensions({ { template = "/nodes/{}/translation", type = "float3", access = "rw", extension = "X" } })`)).toThrow();
  });
});

describe("engine.lua ObjectModel.adoc deviations (gltf-cts)", () => {
  // Runs `body` (Lua source using `rt`) in onStart against `gltf` (Lua table
  // source) and leaves the results in the global OUT.
  function run(lua: LuaEngine, gltf: string, body: string) {
    lua.doStringSync(`
      OUT = {}
      local SETUP = function(rt) rt.onStart(function() ${body} end) end
      CreateEngine(SETUP)({ gltf = ${gltf} }).start()
    `);
  }
  it("`*.length` of an absent array is valid and 0", () => {
    const lua = freshLua();
    run(lua, "{ nodes = { { children = { 1.0 } }, {} } }", `
      for _, p in ipairs({ "/skins.length", "/animations.length", "/cameras.length", "/materials.length", "/meshes.length", "/scenes.length", "/nodes/1/children.length" }) do
        local r = rt.ptrGet(p, "int")
        OUT[p] = (r.isValid and r.value == 0) and "ok" or "bad"
      end
      OUT.nodes = rt.ptrGet("/nodes.length", "int").value
      OUT.missing = rt.ptrGet("/nodes/9/children.length", "int").isValid`);
    expect(lua.doStringSync("return OUT['/skins.length'] .. OUT['/animations.length'] .. OUT['/nodes/1/children.length']")).toBe("okokok");
    expect(lua.doStringSync("return OUT['/meshes.length'] .. OUT['/scenes.length']")).toBe("okok");
    expect(lua.doStringSync("return OUT.nodes")).toBe(2);
    expect(lua.doStringSync("return OUT.missing")).toBe(false);
  });
  it("a matrix-only node: translation from the matrix, rotation / scale undefined, translation writable", () => {
    const lua = freshLua();
    run(lua, "{ nodes = { { matrix = { 1,0,0,0, 0,1,0,0, 0,0,1,0, 3,4,5,1 } } } }", `
      local t = rt.ptrGet("/nodes/0/translation", "float3")
      OUT.t = t.isValid and (t.value[1] .. "," .. t.value[2] .. "," .. t.value[3]) or "invalid"
      OUT.r = rt.ptrGet("/nodes/0/rotation", "float4").isValid
      OUT.s = rt.ptrGet("/nodes/0/scale", "float3").isValid
      OUT.setT = rt.ptrSet("/nodes/0/translation", "float3", { 7.0, 8.0, 9.0 })
      OUT.setR = rt.ptrSet("/nodes/0/rotation", "float4", { 0.0, 0.0, 0.0, 1.0 })
      local b = rt.ptrGet("/nodes/0/translation", "float3")
      OUT.back = b.value[1] .. "," .. b.value[2] .. "," .. b.value[3]`);
    expect(lua.doStringSync("return OUT.t")).toBe("3.0,4.0,5.0");
    expect([lua.doStringSync("return OUT.r"), lua.doStringSync("return OUT.s")]).toEqual([false, false]);
    expect([lua.doStringSync("return OUT.setT"), lua.doStringSync("return OUT.setR")]).toEqual([true, false]);
    expect(lua.doStringSync("return OUT.back")).toBe("7.0,8.0,9.0");
  });
  it("template parameter ids are JSON-pointer escaped", () => {
    const lua = freshLua();
    run(lua, "{ nodes = { {}, { translation = { 1.0, 2.0, 3.0 } } } }", `
      local a = rt.ptrGet("/nodes/[my~1index]/translation", { ["my/index"] = 1.0 }, "float3")
      local b = rt.ptrGet("/nodes/[a~0b]/translation", { ["a~b"] = 1.0 }, "float3")
      OUT.a = a.isValid and a.value[3] or -1
      OUT.b = b.isValid and b.value[3] or -1`);
    expect([lua.doStringSync("return OUT.a"), lua.doStringSync("return OUT.b")]).toEqual([3, 3]);
  });
});
