// Compiled-engine guard for the pointer-string memo (@gltfi/kernel
// pointer-memo.ts, docs/design/pointer-string-memo.md). rt.ptrSet shares the
// kernel's canWritePointer and now reads memoized pointer tokens; with the
// memo warm its result must still follow the live Object Model registry, take
// the failing branch for invalid targets every time, kill in-flight
// interpolations and notify the host on every successful write. Companion to
// packages/runtime/test/pointer-memo.test.ts (interpreter) and
// packages/kernel/test/pointer-memo.test.ts.
import { describe, expect, it } from "vitest";
import { ObjectModelRegistry } from "@gltfi/kernel";
import { createEngine } from "../src/engine.js";

const row = (type: "float" | "int", access: "rw" | "ro") => [{ template: "/extensions/EXT_test/items/{}/level", type, access, extension: "EXT_test" }];

describe("rt.ptrSet with a warm pointer-string memo", () => {
  it("follows Object Model templates registered / unregistered at run time", () => {
    const registry = new ObjectModelRegistry(row("float", "rw"));
    const results: boolean[] = [];
    const writes: string[] = [];
    const factory = createEngine((rt) => {
      rt.onTick(() => {
        results.push(rt.ptrSet("/extensions/EXT_test/items/0/level", "float", 0.5));
      });
    });
    const engine = factory({ gltf: { extensions: { EXT_test: { items: [{ level: 1 }] } } }, objectModelExtensions: registry, onPointerSet: (p) => writes.push(p) });
    engine.start();
    const tick = (n: number) => {
      for (let i = 0; i < n; i += 1) {
        engine.advance(1 / 60);
      }
    };
    tick(3);
    registry.unregister("EXT_test");
    tick(2);
    registry.register(row("float", "ro"));
    tick(2);
    registry.unregister("EXT_test");
    registry.register(row("int", "rw"));
    tick(2);
    registry.unregister("EXT_test");
    registry.register(row("float", "rw"));
    tick(2);
    expect(results).toEqual([true, true, true, false, false, false, false, false, false, true, true]);
    expect(writes).toHaveLength(5);
  });

  it("valid and invalid targets alternate correctly, and every successful write reaches the host", () => {
    const results: boolean[] = [];
    const writes: Array<{ pointer: string; value: unknown }> = [];
    const factory = createEngine((rt) => {
      rt.onTick(() => {
        results.push(rt.ptrSet("/nodes/[i]/translation", { i: 0 }, "float3", [1, 2, 3]));
        results.push(rt.ptrSet("/nodes/[i]/translation", { i: 9 }, "float3", [1, 2, 3]));
        results.push(rt.ptrSet("/nodes/0/globalMatrix", "float4x4", [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]));
        results.push(rt.ptrSet("/nodes/0/translation", "float4", [0, 0, 0, 1]));
        results.push(rt.ptrSet("/nodes/0/translation", "float3", [1, 2, 3]));
      });
    });
    const engine = factory({ gltf: { nodes: [{ translation: [1, 2, 3] }] }, onPointerSet: (pointer, value) => writes.push({ pointer, value }) });
    engine.start();
    for (let i = 0; i < 4; i += 1) {
      engine.advance(1 / 60);
    }
    expect(results).toEqual(Array.from({ length: 4 }, () => [true, false, false, false, true]).flat());
    expect(writes).toHaveLength(8);
    expect(writes.every((w) => w.pointer === "/nodes/0/translation" && JSON.stringify(w.value) === "[1,2,3]")).toBe(true);
  });

  it("still kills an in-flight ptrInterp on every cycle (spec pointer/set step 5)", () => {
    const writes: unknown[] = [];
    let done = 0;
    let phase = 0;
    const factory = createEngine((rt) => {
      rt.onTick(() => {
        if (phase === 1) {
          rt.ptrInterp("/nodes/0/translation", "float3", [10, 10, 10], 1, [0, 0], [1, 1], () => {
            done += 1;
          });
        } else if (phase === 2) {
          rt.ptrSet("/nodes/0/translation", "float3", [5, 5, 5]);
        }
        phase = 0;
      });
    });
    const engine = factory({ gltf: { nodes: [{ translation: [0, 0, 0] }] }, onPointerSet: (_p, v) => writes.push(v) });
    engine.start();
    for (let cycle = 0; cycle < 3; cycle += 1) {
      phase = 1;
      engine.advance(0.1);
      engine.advance(0.1);
      phase = 2;
      engine.advance(0.1);
      expect(writes[writes.length - 1], `cycle ${cycle}`).toEqual([5, 5, 5]);
      const before = writes.length;
      engine.advance(1);
      engine.advance(1);
      expect(writes.length, `cycle ${cycle}: a killed interpolation writes nothing more`).toBe(before);
      expect(done, `cycle ${cycle}: its done flow never fires`).toBe(0);
    }
  });
});
