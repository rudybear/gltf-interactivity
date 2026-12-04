// KHR_interactivity JSON Pointer Template parsing/formatting: pointer/get,
// pointer/set, pointer/interpolate all carry a `pointer` config string whose
// "/"-delimited segments are either literal reference tokens, an int
// template parameter `[name]`, or a ref template parameter `{name}`. A
// literal segment that needs a literal bracket character doubles it
// (`[[` -> `[`, `]]` -> `]`, `{{` -> `{`, `}}` -> `}`); standard JSON Pointer
// escapes (`~0` -> `~`, `~1` -> `/`) are untouched inside LITERAL segments, but
// a template PARAMETER id is decoded (`[my~1index]` is the input socket
// `my/index`) and re-encoded by formatPointerTemplate.
import type { PtrSegment, PtrTemplate } from "./model.js";

const INT_PARAM = /^\[([^[\]]+)\]$/;
const REF_PARAM = /^\{([^{}]+)\}$/;

const decodeId = (id: string) => id.replace(/~1/g, "/").replace(/~0/g, "~");
const encodeId = (id: string) => id.replace(/~/g, "~0").replace(/\//g, "~1");

export function parsePointerTemplate(pointer: string): PtrTemplate {
  const raw = pointer.split("/");
  // Pointers always start with "/"; raw[0] is the empty string before it.
  const segments: PtrSegment[] = [];
  for (let i = 1; i < raw.length; i += 1) {
    const seg = raw[i];
    const intMatch = INT_PARAM.exec(seg);
    if (intMatch) {
      segments.push({ k: "int", name: decodeId(intMatch[1]) });
      continue;
    }
    const refMatch = REF_PARAM.exec(seg);
    if (refMatch) {
      segments.push({ k: "ref", name: decodeId(refMatch[1]) });
      continue;
    }
    const text = seg.replace(/\[\[/g, "[").replace(/\]\]/g, "]").replace(/\{\{/g, "{").replace(/\}\}/g, "}");
    segments.push({ k: "lit", text });
  }
  return { segments };
}

// Ordered list of the template's parameter names (int then ref, in the order
// they appear in the pointer) — matches the dynamic value-socket names the
// spec generates for a pointer/get|set|interpolate node's `pointerTemplate`
// configSockets.
export function pointerTemplateParams(template: PtrTemplate): Array<{ name: string; kind: "int" | "ref" }> {
  const out: Array<{ name: string; kind: "int" | "ref" }> = [];
  for (const seg of template.segments) {
    if (seg.k === "int" || seg.k === "ref") {
      out.push({ name: seg.name, kind: seg.k });
    }
  }
  return out;
}

export function formatPointerTemplate(template: PtrTemplate): string {
  const parts = template.segments.map((seg) => {
    if (seg.k === "int") {
      return `[${encodeId(seg.name)}]`;
    }
    if (seg.k === "ref") {
      return `{${encodeId(seg.name)}}`;
    }
    return seg.text.replace(/\[/g, "[[").replace(/\]/g, "]]").replace(/\{/g, "{{").replace(/\}/g, "}}");
  });
  return `/${parts.join("/")}`;
}
