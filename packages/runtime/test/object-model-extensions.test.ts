// Host-supplied extension Object Model templates (draft / vendor extensions):
// instance-scoped `objectModelExtensions` on InteractivityRuntime / createRuntime.
import { describe, expect, it } from "vitest";
import { InteractivityRuntime, type SceneAdapter } from "../src/host.js";
import type { Graph } from "../src/interpreter.js";
import type { OmExtensionRow } from "../src/index.js";

const ROWS: OmExtensionRow[] = [
  { template: "/extensions/KHR_audio_emitter/sources/{}/playing", type: "bool", access: "rw", extension: "KHR_audio_emitter" },
  { template: "/extensions/KHR_audio_emitter/emitters/{}/gain", type: "float", access: "rw", extension: "KHR_audio_emitter" },
  { template: "/extensions/KHR_audio_emitter/emitters.length", type: "int", access: "ro", extension: "KHR_audio_emitter" }
];

function gltf() {
  return { extensions: { KHR_audio_emitter: { emitters: [{ gain: 1 }], sources: [{}] } } };
}

// onStart -> pointer/set(pointer, type, value) -> out: flag.set? Instead the
// adapter sees successful writes; the `err` flow sets variable 0 to true.
const TYPE = { bool: 0, int: 1, float: 2 } as const;
function setGraph(pointer: string, sig: "bool" | "float" | "int", value: boolean | number): Graph {
  return {
    types: [{ signature: "bool" }, { signature: "int" }, { signature: "float" }],
    variables: [{ type: 0, value: [false] }],
    declarations: [{ op: "event/onStart" }, { op: "pointer/set" }, { op: "variable/set" }],
    nodes: [
      { declaration: 0, flows: { out: { node: 1, socket: "in" } } },
      {
        declaration: 1,
        configuration: { pointer: { value: [pointer] }, type: { value: [TYPE[sig]] } },
        values: { value: { type: TYPE[sig], value: [value] }, id: { type: 1, value: [0] } },
        flows: { err: { node: 2, socket: "in" } }
      },
      { declaration: 2, configuration: { variables: { value: [0] } }, values: { "0": { type: 0, value: [true] } } }
    ]
  } as unknown as Graph;
}

function run(pointer: string, sig: "bool" | "float" | "int", value: boolean | number, rows?: OmExtensionRow[]) {
  const writes: Array<{ pointer: string; value: unknown }> = [];
  const adapter: SceneAdapter = { applyPointer: (p, v) => void writes.push({ pointer: p, value: v }) };
  const g = setGraph(pointer.replace(/\/(\d+)\//, "/[id]/"), sig, value);
  const rt = new InteractivityRuntime(g, gltf(), undefined, { objectModelExtensions: rows });
  rt.bindAdapter(adapter);
  rt.start();
  return { writes };
}

describe("objectModelExtensions (instance-scoped)", () => {
  it("a registered extension pointer is written through pointer/set", () => {
    const { writes } = run("/extensions/KHR_audio_emitter/sources/0/playing", "bool", true, ROWS);
    expect(writes).toEqual([{ pointer: "/extensions/KHR_audio_emitter/sources/0/playing", value: true }]);
    expect(run("/extensions/KHR_audio_emitter/emitters/0/gain", "float", 0.5, ROWS).writes).toHaveLength(1);
  });

  it("an unregistered pointer is still invalid (err flow, no write)", () => {
    expect(run("/extensions/KHR_audio_emitter/sources/0/playing", "bool", true).writes).toEqual([]);
    expect(run("/extensions/KHR_audio_emitter/sources/0/other", "bool", true, ROWS).writes).toEqual([]);
  });

  it("the registered type is enforced and read-only rows reject writes", () => {
    // gain is float; an int-typed write is a type mismatch.
    expect(run("/extensions/KHR_audio_emitter/emitters/0/gain", "int", 1, ROWS).writes).toEqual([]);
    expect(run("/extensions/KHR_audio_emitter/emitters.length", "int", 3, ROWS).writes).toEqual([]);
  });

  it("registrations do not leak across runtime instances", () => {
    const a = run("/extensions/KHR_audio_emitter/sources/0/playing", "bool", true, ROWS);
    const b = run("/extensions/KHR_audio_emitter/sources/0/playing", "bool", true);
    const c = run("/extensions/KHR_audio_emitter/sources/0/playing", "bool", true, []);
    expect(a.writes).toHaveLength(1);
    expect(b.writes).toHaveLength(0);
    expect(c.writes).toHaveLength(0);
  });

  it("rejects malformed rows when the runtime is built", () => {
    expect(() => run("/extensions/KHR_audio_emitter/sources/0/playing", "bool", true, [{ template: "/nodes/{}/translation", type: "float3", access: "rw", extension: "X" }])).toThrow();
  });
});
