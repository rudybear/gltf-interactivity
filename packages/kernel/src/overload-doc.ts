// Human-readable overload text derived from the registry rows, used by the
// source-language parsers to explain why a call was rejected when it names a
// type combination the spec does not define for the operation (e.g. a
// float2x2 square root, math/transform with the matrix first). Pure over
// OP_REGISTRY; adds no behavior of its own.
import { OP_REGISTRY, type Generic, type OpOverload, type TypeSig } from "./registry.js";

function socketText(type: TypeSig | Generic): string {
  switch (type) {
    case "N":
      return "floatN (float, float2, float3 or float4)";
    case "F":
      return "F (any float scalar, vector or matrix)";
    case "M":
      return "M (float2x2, float3x3 or float4x4)";
    case "T":
      return "T (any type)";
    default:
      return type;
  }
}

function rowText(row: OpOverload): string {
  const ins = row.inputs.map((i) => `${i.name}: ${socketText(i.type)}`).join(", ");
  const outs = row.outputs.map((o) => `${o.name}: ${socketText(o.type)}`).join(", ");
  return `(${ins}) -> ${outs}`;
}

// "(a: float2, b: float2x2) -> value: float2; (a: float3, ...) -> ..." for
// every overload row of `op`, or "<unknown op>" when the op is not registered.
export function describeOverloads(op: string): string {
  const spec = OP_REGISTRY.get(op);
  if (!spec) {
    return `<unknown op ${op}>`;
  }
  return spec.overloads.map(rowText).join("; ");
}

// Full diagnostic text for a call whose argument types match no overload.
// `argTypes` lists the argument types seen in socket order (input names are
// taken from the first row).
export function describeNoOverload(op: string, argTypes: ReadonlyArray<string | undefined>): string {
  const seen = argTypes.map((t) => t ?? "?").join(", ");
  return `${op}: no overload accepts argument types (${seen}); the spec defines: ${describeOverloads(op)}`;
}
