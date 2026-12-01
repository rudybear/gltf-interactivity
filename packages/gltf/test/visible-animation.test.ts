// glTF 2.1 `visible` animation target in the viewer's animation player.
import { describe, expect, it } from "vitest";
import { applyAnimationFrame, buildRenderScene } from "../src/index.js";

function doc(asset: Record<string, string>, nodeExt?: boolean) {
  const bin = new Uint8Array(16);
  const dv = new DataView(bin.buffer);
  [0, 1, 2].forEach((t, i) => dv.setFloat32(i * 4, t, true));
  bin.set([1, 0, 1], 12);
  return {
    json: {
      asset,
      scene: 0,
      scenes: [{ nodes: [0] }],
      meshes: [],
      nodes: [nodeExt ? { extensions: { KHR_node_visibility: { visible: false } } } : {}],
      buffers: [{ byteLength: 16 }],
      bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 12 }, { buffer: 0, byteOffset: 12, byteLength: 3 }],
      accessors: [
        { bufferView: 0, componentType: 5126, count: 3, type: "SCALAR", min: [0], max: [2] },
        { bufferView: 1, componentType: 5121, count: 3, type: "SCALAR" }
      ],
      animations: [{ samplers: [{ input: 0, output: 1, interpolation: "STEP" }], channels: [{ sampler: 0, target: { node: 0, path: "visible" } }] }]
    },
    binaryChunk: bin.buffer
  } as never;
}

describe("viewer animation player: visible channel", () => {
  it("applies STEP visible when minVersion >= 2.1", async () => {
    const scene = await buildRenderScene(doc({ version: "2.1", minVersion: "2.1" }));
    applyAnimationFrame(scene, 0.5);
    expect(scene.nodes[0].visible).toBe(true);
    applyAnimationFrame(scene, 1.2);
    expect(scene.nodes[0].visible).toBe(false);
    applyAnimationFrame(scene, 2.0);
    expect(scene.nodes[0].visible).toBe(true);
  });
  it("combines with KHR_node_visibility (core && extension)", async () => {
    const scene = await buildRenderScene(doc({ version: "2.1", minVersion: "2.1" }, true));
    applyAnimationFrame(scene, 0.5);
    expect(scene.nodes[0].visible).toBe(false);
  });
  it("ignores the channel without minVersion >= 2.1", async () => {
    for (const asset of [{ version: "2.1" }, { version: "2.0" }]) {
      const scene = await buildRenderScene(doc(asset));
      applyAnimationFrame(scene, 1.2);
      expect(scene.nodes[0].visible).toBe(true);
    }
  });
});
