// Asset-aware pointer checks (glTF 2.1 Object Model additions). The plain
// graph validator (validate.ts) never sees the glTF asset, so these live in a
// separate opt-in pass that tools (gltfi validate, @gltfi/verify) run when the
// asset is known.
//
//   GV170 (warning)  graph uses a promoted glTF 2.1 core pointer (node visible,
//                    material emissiveStrength) but the asset's
//                    minVersion is < 2.1 (or absent): forward-compat gating,
//                    the pointer will not resolve at runtime (get -> isValid
//                    false, set/interpolate -> err).
//   GV171 (error)    the pointer/get|set|interpolate configured `type` does not
//                    match the Object Model type of a 2.1 core pointer.
//   GV172 (warning)  pointer/set or pointer/interpolate targets a read-only
//                    2.1 pointer (always takes the `err` flow).
import { core21Active, core21PointerInfo } from "./object-model-21.js";
import type { ValidationDiagnostic } from "./validate.js";

const S = "Object Model > glTF 2.1 core pointers";

function substitute(template: string): string {
  return template
    .split("/")
    .map((seg) => ((seg.startsWith("[") && seg.endsWith("]")) || (seg.startsWith("{") && seg.endsWith("}")) ? "0" : seg))
    .join("/");
}

export function validateGraphPointers(graph: unknown, gltf: unknown, graphIndex?: number): ValidationDiagnostic[] {
  const out: ValidationDiagnostic[] = [];
  const g = graph as { types?: Array<{ signature?: string }>; nodes?: any[]; declarations?: Array<{ op?: string }> } | null;
  if (!g || !Array.isArray(g.nodes) || !Array.isArray(g.declarations)) {
    return out;
  }
  const active = core21Active(gltf);
  g.nodes.forEach((node, nodeIndex) => {
    const op = g.declarations?.[node?.declaration]?.op;
    if (op !== "pointer/get" && op !== "pointer/set" && op !== "pointer/interpolate") {
      return;
    }
    const template = node.configuration?.pointer?.value?.[0];
    if (typeof template !== "string") {
      return;
    }
    const info = core21PointerInfo(substitute(template));
    if (!info) {
      return;
    }
    const base = { nodeIndex, section: S, path: `nodes[${nodeIndex}].configuration.pointer`, ...(graphIndex !== undefined ? { graphIndex } : {}) };
    if (info.gated && !active) {
      out.push({
        ...base,
        severity: "warning",
        code: "GV170",
        message: `pointer "${template}" is a glTF 2.1 core Object Model pointer but the asset's minVersion is below 2.1 (or absent); it will not resolve (pointer/get: isValid=false, pointer/set and pointer/interpolate: err)`
      });
    }
    const typeIndex = node.configuration?.type?.value?.[0];
    const sig = typeof typeIndex === "number" ? g.types?.[typeIndex]?.signature : undefined;
    if (sig !== undefined && sig !== info.type) {
      out.push({
        ...base,
        severity: "error",
        outcome: "rejectGraph",
        code: "GV171",
        message: `pointer "${template}" has Object Model type "${info.type}" but the node is configured with type "${sig}"`
      });
    }
    if (info.readOnly && op !== "pointer/get") {
      out.push({
        ...base,
        severity: "warning",
        code: "GV172",
        message: `pointer "${template}" is read-only; ${op} will always take the err flow`
      });
    }
  });
  return out;
}
