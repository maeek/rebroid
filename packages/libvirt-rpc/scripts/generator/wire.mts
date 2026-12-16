// The wire signature of envelope files and allowlisted procedures: what goes
// on the wire, with the names of types and fields left out. The update
// workflow compares signatures between libvirt releases.

import { GeneratorError, UNBOUNDED, type Program } from "./model.mts";
import type { Declaration, Definition } from "./parse.mts";

/** What the signatures need from the generator. */
export type WireModel = {
  definitions: { definition: Definition; envelope: boolean; file: string }[];
  types: ReadonlyMap<string, Definition>;
  programs: readonly Program[];
  /** Resolves a number literal or constant name. */
  value(text: string): number;
};

/**
 * One line per envelope file and allowlisted procedure describing exactly
 * what goes on the wire: numbers, stream kind and the expanded argument,
 * result and message types with resolved bounds. Names of types and fields
 * are left out, so only encoding changes show.
 */
export function wireSignatures(model: WireModel): Map<string, string> {
  const result = new Map<string, string>();
  const envelopeFiles = new Map<string, string[]>();
  for (const { definition, envelope, file } of model.definitions) {
    if (!envelope) continue;
    const parts = envelopeFiles.get(file) ?? [];
    if (definition.kind === "const") {
      parts.push(`${definition.name}=${model.value(definition.value)}`);
    } else if (definition.kind === "enum") {
      const values = definition.values.map(
        (value) => `${value.name}=${model.value(value.value)}`,
      );
      parts.push(`enum{${values.join(",")}}`);
    } else {
      parts.push(
        wireOf(
          model,
          definition.kind === "typedef"
            ? definition.declaration.name
            : definition.name,
        ),
      );
    }
    envelopeFiles.set(file, parts);
  }
  for (const [file, parts] of envelopeFiles) result.set(file, parts.join(";"));
  for (const program of model.programs) {
    const upper = program.prefix.toUpperCase();
    const header = `${model.value(`${upper}_PROGRAM`)}/${model.value(`${upper}_PROTOCOL_VERSION`)}`;
    for (const procedure of program.procedures) {
      const part = (name: string | null): string =>
        name === null ? "void" : wireOf(model, name);
      result.set(
        procedure.name,
        [
          `${header}/${procedure.number}`,
          procedure.stream,
          `args=${part(procedure.args)}`,
          `ret=${part(procedure.ret)}`,
          `msg=${part(procedure.message)}`,
        ].join(" "),
      );
    }
  }
  return result;
}

function wireOf(
  model: WireModel,
  name: string,
  open = new Set<string>(),
): string {
  const definition = model.types.get(name);
  if (!definition) throw new GeneratorError(`unknown type ${name}`);
  if (definition.kind === "enum") return "int";
  if (open.has(name)) return `ref(${name})`;
  open.add(name);
  const declaration = (item: Declaration | null | undefined): string =>
    item ? wireOfDeclaration(model, item, open) : "void";
  let wire: string;
  if (definition.kind === "typedef") {
    wire = declaration(definition.declaration);
  } else if (definition.kind === "struct") {
    wire = `struct{${definition.members.map(declaration).join(",")}}`;
  } else if (definition.kind === "union") {
    const arms = definition.cases.map(
      (arm) =>
        `${arm.values.map((value) => model.value(value)).join("|")}:${declaration(arm.declaration)}`,
    );
    if (definition.defaultCase !== undefined) {
      arms.push(`default:${declaration(definition.defaultCase)}`);
    }
    wire = `union(${declaration(definition.discriminant)}){${arms.join(",")}}`;
  } else {
    throw new GeneratorError(`${name} is not a type`);
  }
  open.delete(name);
  return wire;
}

function wireOfDeclaration(
  model: WireModel,
  declaration: Declaration,
  open: Set<string>,
): string {
  const { type, fixed, variable } = declaration;
  let base: string;
  if (type.kind === "primitive") base = type.primitive;
  else if (type.kind === "char") base = "int";
  else if (type.kind === "named") base = wireOf(model, type.name, open);
  else base = type.kind;
  if (fixed !== undefined) base += `[${model.value(fixed)}]`;
  else if (variable !== undefined) {
    const bound = variable === null ? UNBOUNDED : model.value(variable);
    base += `<${bound}>`;
  }
  return declaration.optional ? `*${base}` : base;
}
