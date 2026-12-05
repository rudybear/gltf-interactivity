// A FLOAT pointer whose path ends in /rotation (KHR_texture_transform) must
// interpolate linearly, never slerp: slerp only applies to float4 quaternions.
import { describe, expect, it } from "vitest";
import { InteractivityRuntime } from "../src/host.js";
import type { Graph } from "../src/interpreter.js";

const FLOAT = 0;
const FLOAT2 = 1;
const PTR = "/materials/0/pbrMetallicRoughness/baseColorTexture/extensions/KHR_texture_transform/rotation";

describe("pointer/interpolate on a float rotation pointer", () => {
  it("KHR_texture_transform rotation 0 -> 1 over 1 s is 0.5 at t=0.5 (linear, not slerp)", () => {
    const graph: Graph = {
      types: [{ signature: "float" }, { signature: "float2" }],
      variables: [],
      declarations: [{ op: "event/onStart" }, { op: "pointer/interpolate" }],
      nodes: [
        { declaration: 0, flows: { out: { node: 1, socket: "in" } } },
        {
          declaration: 1,
          configuration: { pointer: { value: [PTR] }, type: { value: [FLOAT] } },
          values: {
            duration: { type: FLOAT, value: [1] },
            value: { type: FLOAT, value: [1] },
            p1: { type: FLOAT2, value: [0, 0] },
            p2: { type: FLOAT2, value: [1, 1] }
          }
        }
      ]
    };
    const gltf = {
      materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0, extensions: { KHR_texture_transform: { rotation: 0 } } } } }]
    };
    const calls: Array<{ pointer: string; value: unknown }> = [];
    const runtime = new InteractivityRuntime(graph, gltf, undefined, { validate: false });
    runtime.bindAdapter({ applyPointer: (pointer, value) => calls.push({ pointer, value }) });
    runtime.start();
    runtime.tick(0.5);
    const last = calls[calls.length - 1];
    expect(last.pointer).toBe(PTR);
    const v = last.value as number | number[];
    expect(Array.isArray(v) ? v[0] : v).toBeCloseTo(0.5, 6);
  });
});
