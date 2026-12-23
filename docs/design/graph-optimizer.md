# Graph optimizer (`@gltfi/optimize`, `gltfi optimize`)

Explicit rewrites of a graph into a smaller one with the same behaviour. Opt-in:
no importer, exporter, runtime or `apply` calls it. With it unused, every output
of the toolchain is what it was.

## merge-sequences

The exporter writes a list of statements as nested two-output sequences:
`seq(a, seq(b, seq(c, d)))`. The spec allows one `flow/sequence` with any number
of outputs, and each sequence node costs a full flow activation. The pass
replaces an output that leads to another sequence by that sequence's outputs, in
place: `seq(a, b, c, d)`.

Why it is safe: a sequence has no state, no `err` flow and no values; it
activates its outputs one after the other in ascending UTF-16 order of their
ids. The merged node activates the same targets in the same order.

Not merged:

- an inner sequence entered by more than one flow (it would have to be copied);
- a link to a socket other than `in` (it does nothing and must go on doing nothing);
- an inner sequence without outputs;
- an inner sequence, or the link to it, with extra properties such as `extras`;
- a `flow/sequence` that belongs to an extension declaration;
- anything that would exceed the output limit.

**Output limit.** The spec ("Static Limits") lets an implementation reject a
graph whose sequence has too many outputs. The default is 17, the widest sequence
in the Khronos test corpus. `--max-sequence-outputs` changes it. A sequence that
is already wider is left as it is.

**Ids and indices.** A changed sequence gets new output ids, `"0"`..`"9"`, padded
with zeros past ten outputs, because `"10"` sorts before `"2"`. Other nodes keep
their order and content; only indices shift, and `nodeMap` gives the mapping.
Variables, events, types and declarations are not touched.

## What is checked on every run

1. The graph is valid (`GO001`) and import does not approximate it (`GO002`).
2. The result is valid, and original and result come out of import → export as
   the same text (`GO003`). The exporter flattens sequences, so this is an
   independent check of order and targets.
3. The CLI also runs `equivalentGraphs` and, if the asset has a test JSON, the
   interpreter judge before it writes.

## Limits

- `extract` → edit → `apply` writes the nested form again. Run `gltfi optimize`
  after the last `apply`.
- The compiled engines run the same code before and after: import flattens
  sequences anyway. The pass helps the interpreter and the file size.

## Gates

`pnpm conf:optimized` (both corpora optimized, then every runner),
`pnpm fuzz:optimize` (random nested sequences: trace, variables, both graph modes,
compiled engine), and the unit tests in `packages/optimize/test`.
