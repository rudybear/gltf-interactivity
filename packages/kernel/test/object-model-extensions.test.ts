import { describe, expect, it } from "vitest";
import {
  ObjectModelRegistry,
  canWritePointer,
  createObjectModelRegistry,
  gateObjectModelGet,
  getDefaultObjectModelRegistry,
  lookupObjectModelPointer,
  omTemplateToShape,
  registerObjectModelTemplates,
  resolveObjectModelEntry,
  unregisterObjectModelTemplates,
  validateGraphPointers,
  type OmExtensionRow
} from "../src/index.js";

const ROWS: OmExtensionRow[] = [
  { template: "/extensions/KHR_audio_emitter/emitters/{}/gain", type: "float", access: "rw" },
  { template: "/extensions/KHR_audio_emitter/sources/{}/playing", type: "bool", access: "rw" },
  { template: "/extensions/KHR_audio_graph/graphs.length", type: "int", access: "ro" }
];
const GLTF = {
  extensions: {
    KHR_audio_emitter: { emitters: [{ gain: 1 }], sources: [{}] },
    KHR_audio_graph: { graphs: [{}] }
  }
};
const walk = (pointer: string) => {
  let cur: any = GLTF;
  for (const t of pointer.split("/").filter(Boolean)) {
    cur = cur?.[/^\d+$/.test(t) ? Number(t) : t];
  }
  return { value: cur, isValid: cur !== undefined };
};

describe("extension Object Model templates", () => {
  it("converts templates to shapes and rejects malformed ones", () => {
    expect(omTemplateToShape("/a/{}/b/[]/c/{named}")).toBe("/a/#/b/#/c/#");
    expect(() => omTemplateToShape("a/b")).toThrow();
    expect(() => omTemplateToShape("/a//b")).toThrow();
  });

  it("registered rows resolve, type-check and honour read-only", () => {
    const reg = createObjectModelRegistry();
    reg.register(ROWS.map((r) => ({ ...r, extension: r.template.split("/")[2] })));
    const gainPtr = "/extensions/KHR_audio_emitter/emitters/0/gain";
    expect(resolveObjectModelEntry(GLTF, gainPtr, reg)?.type).toBe("float");
    expect(gateObjectModelGet(GLTF, gainPtr, "float", reg)).not.toBeNull();
    expect(gateObjectModelGet(GLTF, gainPtr, "bool", reg)).toBeNull();
    expect(canWritePointer(gainPtr, "float", walk, GLTF, reg)).toBe(true);
    expect(canWritePointer(gainPtr, "float3", walk, GLTF, reg)).toBe(false);
    // `playing` is absent from the asset yet writable (defaults inside an existing source).
    expect(canWritePointer("/extensions/KHR_audio_emitter/sources/0/playing", "bool", walk, GLTF, reg)).toBe(true);
    // Index outside the array is unresolvable.
    expect(canWritePointer("/extensions/KHR_audio_emitter/sources/3/playing", "bool", walk, GLTF, reg)).toBe(false);
    // Read-only row.
    expect(canWritePointer("/extensions/KHR_audio_graph/graphs.length", "int", walk, GLTF, reg)).toBe(false);
    expect(gateObjectModelGet(GLTF, "/extensions/KHR_audio_graph/graphs.length", "int", reg)).not.toBeNull();
  });

  it("unregistered pointers stay invalid", () => {
    const reg = createObjectModelRegistry(ROWS.map((r) => ({ ...r, extension: "KHR_audio_emitter" })).slice(0, 1));
    expect(canWritePointer("/extensions/KHR_audio_emitter/sources/0/playing", "bool", walk, GLTF, reg)).toBe(false);
    expect(canWritePointer("/extensions/KHR_audio_emitter/emitters/0/other", "float", walk, GLTF, reg)).toBe(false);
    expect(lookupObjectModelPointer("/extensions/KHR_audio_emitter/emitters/0/gain", createObjectModelRegistry())).toBeNull();
  });

  it("registry validation: shadowing, wrong extension, interactivity, atomicity", () => {
    const reg = createObjectModelRegistry();
    expect(() => reg.register([{ template: "/nodes/{}/translation", type: "float3", access: "rw" }], { extension: "X" })).toThrow(/under|shadows/);
    expect(() => reg.register([{ template: "/extensions/KHR_x/a", type: "float", access: "rw" }], { extension: "OTHER" })).toThrow(/must sit under/);
    expect(() => reg.register([{ template: "/extensions/KHR_interactivity/a", type: "float", access: "ro" }], { extension: "KHR_interactivity" })).toThrow();
    expect(() => reg.register([{ template: "/extensions/E/a", type: "float", access: "rw" }, { template: "/extensions/E/b", type: "nope" as any, access: "rw" }], { extension: "E" })).toThrow();
    expect(reg.size).toBe(0);
    reg.register([{ template: "/extensions/E/a", type: "float", access: "rw" }], { extension: "E" });
    expect(() => reg.register([{ template: "/extensions/E/a", type: "float", access: "rw", extension: "E2" }])).toThrow();
  });

  it("unregister variants remove rows", () => {
    const reg = new ObjectModelRegistry();
    const off = reg.register(ROWS.slice(0, 1), { extension: "KHR_audio_emitter" });
    reg.register(ROWS.slice(1, 2), { extension: "KHR_audio_emitter" });
    expect(reg.size).toBe(2);
    off();
    expect(reg.size).toBe(1);
    expect(reg.unregister("KHR_audio_emitter")).toBe(1);
    expect(reg.size).toBe(0);
  });

  it("the default registry is opt-in global state and instance registries ignore it", () => {
    const off = registerObjectModelTemplates(ROWS.slice(0, 1), { extension: "KHR_audio_emitter" });
    try {
      const gainPtr = "/extensions/KHR_audio_emitter/emitters/0/gain";
      expect(resolveObjectModelEntry(GLTF, gainPtr)).not.toBeNull();
      expect(resolveObjectModelEntry(GLTF, gainPtr, createObjectModelRegistry())).toBeNull();
    } finally {
      off();
    }
    expect(getDefaultObjectModelRegistry().size).toBe(0);
    registerObjectModelTemplates(ROWS.slice(0, 1), { extension: "KHR_audio_emitter" });
    expect(unregisterObjectModelTemplates("KHR_audio_emitter")).toBe(1);
  });

  it("validateGraphPointers lints against built-in + registered templates", () => {
    const graph = {
      types: [{ signature: "float" }, { signature: "bool" }, { signature: "int" }],
      declarations: [{ op: "pointer/set" }],
      nodes: [
        { declaration: 0, configuration: { pointer: { value: ["/extensions/KHR_audio_emitter/emitters/{id}/gain"] }, type: { value: [0] } } },
        { declaration: 0, configuration: { pointer: { value: ["/extensions/KHR_audio_emitter/emitters/{id}/gain"] }, type: { value: [1] } } },
        { declaration: 0, configuration: { pointer: { value: ["/extensions/KHR_audio_emitter/emitters/{id}/nope"] }, type: { value: [0] } } },
        { declaration: 0, configuration: { pointer: { value: ["/extensions/KHR_audio_graph/graphs.length"] }, type: { value: [2] } } }
      ]
    };
    const rows = ROWS.map((r) => ({ ...r, extension: r.template.split("/")[2] }));
    const codes = validateGraphPointers(graph, GLTF, undefined, { objectModelExtensions: rows }).map((d) => `${d.code}@${d.nodeIndex}`);
    expect(codes).toEqual(["GV174@1", "GV173@2", "GV175@3"]);
    // Without the option nothing is table-checked (back-compat).
    expect(validateGraphPointers(graph, GLTF)).toEqual([]);
  });
});
