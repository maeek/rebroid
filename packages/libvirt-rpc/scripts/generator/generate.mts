// Turns libvirt's .x protocol files and libvirt-api.xml into TypeScript:
// types, XDR encoders and decoders, procedure and event tables, one method
// per allowlisted procedure, and libvirt's enum values as named constants.

import { format, type Options } from "prettier";
import { readApi, type LibvirtApi } from "./api.mts";
import {
  parseProtocol,
  type Declaration,
  type Definition,
  type EnumValue,
  type TypeSpec,
} from "./parse.mts";

export type ProtocolSource = { file: string; text: string };

export type GeneratorInput = {
  libvirtVersion: string;
  /** RPC envelope files: every definition in them is emitted. */
  envelopes: ProtocolSource[];
  /** Program files: only what allowlisted procedures reach is emitted. */
  programs: ProtocolSource[];
  apiXml: string;
  allowlist: string;
  prettier?: Options;
};

export type GeneratedFile = { path: string; text: string };

class GeneratorError extends Error {
  override name = "GeneratorError";
}

/** Procedures whose `.x` annotation says read stream but which carry data both ways. */
const DUPLEX_STREAMS = new Set([
  "REMOTE_PROC_DOMAIN_OPEN_CONSOLE",
  "REMOTE_PROC_DOMAIN_OPEN_CHANNEL",
]);

/** Extra documentation for procedures with historical quirks. */
const PROCEDURE_NOTES: Record<string, string> = {
  REMOTE_PROC_NETWORK_UPDATE:
    "Daemons before 1.2.6 swap `command` and `section` on the wire. Check" +
    " `CONNECT_SUPPORTS_FEATURE` for VIR_DRV_FEATURE_NETWORK_UPDATE_HAS_CORRECT_ORDER" +
    " (16) and swap the two arguments yourself when it is not supported.",
};

const UNBOUNDED = 0xffffffff;

// ---------- allowlist ----------

type AllowlistEntry = { name: string; since?: string | null };

function parseAllowlist(text: string): AllowlistEntry[] {
  const entries: AllowlistEntry[] = [];
  const seen = new Set<string>();
  text.split("\n").forEach((rawLine, index) => {
    const line = rawLine.replace(/#.*/, "").trim();
    if (!line) return;
    const [name, ...options] = line.split(/\s+/);
    const fail = (message: string): never => {
      throw new GeneratorError(`allowlist line ${index + 1}: ${message}`);
    };
    if (!/^[A-Z][A-Z0-9_]*$/.test(name!)) fail(`invalid name ${name}`);
    if (seen.has(name!)) fail(`duplicate ${name}`);
    seen.add(name!);
    const entry: AllowlistEntry = { name: name! };
    for (const option of options) {
      const match = /^since=(none|\d+\.\d+\.\d+)$/.exec(option);
      if (!match) fail(`unknown option ${option}`);
      entry.since = match![1] === "none" ? null : match![1]!;
    }
    entries.push(entry);
  });
  return entries;
}

// ---------- names ----------

const camel = (snake: string): string =>
  snake
    .toLowerCase()
    .replace(/_([a-z0-9])/g, (_, character: string) => character.toUpperCase());

const pascal = (snake: string): string => {
  const value = camel(snake);
  return value[0]!.toUpperCase() + value.slice(1);
};

/** libvirt field names, camel-cased only where they contain underscores. */
const fieldName = (name: string): string =>
  name.includes("_") ? camel(name) : name;

/** Keys of a constant group: members without their shared prefix. */
function stripSharedPrefix(names: string[]): string[] {
  const segments = names.map((name) => name.split("_"));
  let shared = Math.min(...segments.map((parts) => parts.length - 1));
  for (let index = 0; index < shared; index += 1) {
    const part = segments[0]![index];
    if (segments.some((parts) => parts[index] !== part)) shared = index;
  }
  while (
    shared > 0 &&
    segments.some((parts) => /^[0-9]/.test(parts[shared]!))
  ) {
    shared -= 1;
  }
  return segments.map((parts) => parts.slice(shared).join("_"));
}

// ---------- generation ----------

type Procedure = {
  key: string;
  name: string;
  number: number;
  stream: "none" | "read" | "write" | "duplex";
  since: string | null;
  api: string | null;
  args: string | null;
  ret: string | null;
  message: string | null;
};

type Program = {
  prefix: string;
  procedures: Procedure[];
};

class Generator {
  private readonly api: LibvirtApi;
  private readonly definitions: {
    definition: Definition;
    envelope: boolean;
    file: string;
  }[] = [];
  private readonly constants = new Map<string, string>();
  private readonly resolvedConstants = new Map<string, number>();
  private readonly types = new Map<string, Definition>();
  private readonly typeNames = new Map<string, string>();
  private readonly reachable = new Set<string>();
  private readonly programs: Program[] = [];

  constructor(input: GeneratorInput) {
    this.api = readApi(input.apiXml);
    const sources = [
      ...input.envelopes.map((source) => ({ source, envelope: true })),
      ...input.programs.map((source) => ({ source, envelope: false })),
    ];
    for (const { source, envelope } of sources) {
      const definitions = parseProtocol(source.text, source.file);
      const prefix = envelope ? null : programPrefixOf(definitions, source);
      for (const definition of definitions) {
        this.definitions.push({ definition, envelope, file: source.file });
        this.register(definition, prefix);
      }
    }
    const allowlist = parseAllowlist(input.allowlist);
    this.collectPrograms(allowlist);
  }

  private register(definition: Definition, prefix: string | null): void {
    if (definition.kind === "const") {
      this.defineConstant(definition.name, definition.value);
      return;
    }
    const name =
      definition.kind === "typedef"
        ? definition.declaration.name
        : definition.name;
    if (this.types.has(name)) {
      throw new GeneratorError(`type ${name} is defined twice`);
    }
    this.types.set(name, definition);
    this.typeNames.set(name, typeNameOf(name, prefix));
    if (definition.kind === "enum") {
      for (const value of definition.values) {
        this.defineConstant(value.name, value.value);
      }
    }
  }

  private defineConstant(name: string, value: string): void {
    if (this.constants.has(name)) {
      throw new GeneratorError(`constant ${name} is defined twice`);
    }
    this.constants.set(name, value);
  }

  /** Resolves a number literal or constant name, including libvirt's C constants. */
  value(text: string, seen = new Set<string>()): number {
    if (/^-?(?:0x[0-9a-f]+|[0-9]+)$/i.test(text)) return Number(text);
    const known = this.resolvedConstants.get(text);
    if (known !== undefined) return known;
    const raw = this.constants.get(text);
    let value: number | undefined;
    if (raw !== undefined && !seen.has(text)) {
      seen.add(text);
      value = this.value(raw, seen);
    } else {
      value = this.api.constants.get(text);
    }
    if (value === undefined) {
      throw new GeneratorError(`unknown constant ${text}`);
    }
    this.resolvedConstants.set(text, value);
    return value;
  }

  private collectPrograms(allowlist: AllowlistEntry[]): void {
    const byName = new Map<
      string,
      { prefix: string; value: EnumValue; program: Program }
    >();
    for (const { definition, envelope } of this.definitions) {
      if (envelope || definition.kind !== "enum") continue;
      const match = /^(.+)_procedure$/.exec(definition.name);
      if (!match) continue;
      const prefix = match[1]!;
      const program: Program = { prefix, procedures: [] };
      this.programs.push(program);
      for (const value of definition.values) {
        byName.set(value.name, { prefix, value, program });
      }
    }
    const unknown = allowlist.filter((entry) => !byName.has(entry.name));
    if (unknown.length > 0) {
      throw new GeneratorError(
        `unknown procedures in allowlist: ${unknown.map((entry) => entry.name).join(", ")}`,
      );
    }
    const unresolved: string[] = [];
    for (const entry of allowlist) {
      const { prefix, value, program } = byName.get(entry.name)!;
      const procedure = this.procedure(prefix, value, entry);
      if (procedure.since === undefined) {
        unresolved.push(entry.name);
        continue;
      }
      program.procedures.push(procedure as Procedure);
    }
    if (unresolved.length > 0) {
      throw new GeneratorError(
        `no libvirt API version found for ${unresolved.join(", ")}; add since=<version> or since=none to the allowlist`,
      );
    }
    for (const program of this.programs) {
      program.procedures.sort((left, right) => left.number - right.number);
    }
  }

  private procedure(
    prefix: string,
    value: EnumValue,
    entry: AllowlistEntry,
  ): Omit<Procedure, "since"> & { since: string | null | undefined } {
    const base = value.name
      .slice(`${prefix.toUpperCase()}_PROC_`.length)
      .toLowerCase();
    const struct = (suffix: string): string | null => {
      const name = `${prefix}_${base}_${suffix}`;
      const definition = this.types.get(name);
      if (!definition) return null;
      if (definition.kind !== "struct") {
        throw new GeneratorError(`${name} is not a struct`);
      }
      this.reach(name);
      return name;
    };
    const args = struct("args");
    const ret = struct("ret");
    const message = struct("msg");
    if (message && (args || ret)) {
      throw new GeneratorError(
        `${value.name} has both a message and call arguments or results`,
      );
    }
    const comment = value.comment ?? "";
    const reads = /@readstream:/.test(comment);
    const writes = /@writestream:/.test(comment);
    if (reads && writes) {
      throw new GeneratorError(`${value.name} declares both stream directions`);
    }
    let stream: Procedure["stream"] = "none";
    if (DUPLEX_STREAMS.has(value.name)) stream = "duplex";
    else if (reads) stream = "read";
    else if (writes) stream = "write";
    if (message && stream !== "none") {
      throw new GeneratorError(`${value.name} is a message with a stream`);
    }
    const api = this.apiFunctionOf(base);
    const eventVersion = this.eventVersionOf(base);
    const since =
      entry.since !== undefined
        ? entry.since
        : message
          ? eventVersion
          : api?.version;
    return {
      key: camel(base),
      name: value.name,
      number: this.value(value.value),
      stream,
      since,
      api: message ? null : (api?.name ?? null),
      args,
      ret,
      message,
    };
  }

  private apiFunctionOf(
    base: string,
  ): { name: string; version: string } | undefined {
    return this.api.functions.get(`vir${base.replaceAll("_", "")}`);
  }

  /** `DOMAIN_EVENT_CALLBACK_LIFECYCLE` was introduced with `VIR_DOMAIN_EVENT_ID_LIFECYCLE`. */
  private eventVersionOf(base: string): string | undefined {
    const match = /^(.+?)_event_(?:callback_)?(.+)$/.exec(base);
    if (!match) return undefined;
    const name = `VIR_${match[1]}_EVENT_ID_${match[2]}`.toUpperCase() as string;
    return this.api.enumVersions.get(name);
  }

  private reach(name: string): void {
    if (this.reachable.has(name)) return;
    const definition = this.types.get(name);
    if (!definition) throw new GeneratorError(`unknown type ${name}`);
    this.reachable.add(name);
    const visit = (declaration: Declaration | null | undefined): void => {
      if (declaration?.type.kind === "named") this.reach(declaration.type.name);
    };
    if (definition.kind === "typedef") visit(definition.declaration);
    else if (definition.kind === "struct") definition.members.forEach(visit);
    else if (definition.kind === "union") {
      visit(definition.discriminant);
      for (const arm of definition.cases) visit(arm.declaration);
      visit(definition.defaultCase);
    }
  }

  // ---------- wire encodings ----------

  /**
   * One line per envelope file and allowlisted procedure describing exactly
   * what goes on the wire: numbers, stream kind and the expanded argument,
   * result and message types with resolved bounds. Names of types and fields
   * are left out, so only encoding changes show.
   */
  encodings(): Map<string, string> {
    const result = new Map<string, string>();
    const envelopeFiles = new Map<string, string[]>();
    for (const { definition, envelope, file } of this.definitions) {
      if (!envelope) continue;
      const parts = envelopeFiles.get(file) ?? [];
      if (definition.kind === "const") {
        parts.push(`${definition.name}=${this.value(definition.value)}`);
      } else if (definition.kind === "enum") {
        const values = definition.values.map(
          (value) => `${value.name}=${this.value(value.value)}`,
        );
        parts.push(`enum{${values.join(",")}}`);
      } else {
        parts.push(
          this.wireOf(
            definition.kind === "typedef"
              ? definition.declaration.name
              : definition.name,
          ),
        );
      }
      envelopeFiles.set(file, parts);
    }
    for (const [file, parts] of envelopeFiles)
      result.set(file, parts.join(";"));
    for (const program of this.programs) {
      const upper = program.prefix.toUpperCase();
      const header = `${this.value(`${upper}_PROGRAM`)}/${this.value(`${upper}_PROTOCOL_VERSION`)}`;
      for (const procedure of program.procedures) {
        const part = (name: string | null): string =>
          name === null ? "void" : this.wireOf(name);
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

  private wireOf(name: string, open = new Set<string>()): string {
    const definition = this.types.get(name);
    if (!definition) throw new GeneratorError(`unknown type ${name}`);
    if (definition.kind === "enum") return "int";
    if (open.has(name)) return `ref(${name})`;
    open.add(name);
    const declaration = (item: Declaration | null | undefined): string =>
      item ? this.wireOfDeclaration(item, open) : "void";
    let wire: string;
    if (definition.kind === "typedef") {
      wire = declaration(definition.declaration);
    } else if (definition.kind === "struct") {
      wire = `struct{${definition.members.map(declaration).join(",")}}`;
    } else if (definition.kind === "union") {
      const arms = definition.cases.map(
        (arm) =>
          `${arm.values.map((value) => this.value(value)).join("|")}:${declaration(arm.declaration)}`,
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

  private wireOfDeclaration(
    declaration: Declaration,
    open: Set<string>,
  ): string {
    const { type, fixed, variable } = declaration;
    let base: string;
    if (type.kind === "primitive") base = type.primitive;
    else if (type.kind === "named") base = this.wireOf(type.name, open);
    else base = type.kind;
    if (fixed !== undefined) base += `[${this.value(fixed)}]`;
    else if (variable !== undefined) base += `<${this.maximum(variable)}>`;
    return declaration.optional ? `*${base}` : base;
  }

  // ---------- TypeScript for declarations ----------

  private typeName(name: string): string {
    const typeName = this.typeNames.get(name);
    if (!typeName) throw new GeneratorError(`unknown type ${name}`);
    return typeName;
  }

  private isEnum(type: TypeSpec): boolean {
    return type.kind === "named" && this.types.get(type.name)?.kind === "enum";
  }

  private baseType(type: TypeSpec): string {
    switch (type.kind) {
      case "primitive":
        if (type.primitive === "hyper" || type.primitive === "uhyper") {
          return "bigint";
        }
        return type.primitive === "bool" ? "boolean" : "number";
      case "string":
        return "string";
      case "opaque":
        return "Uint8Array";
      case "named":
        return this.isEnum(type) ? "number" : this.typeName(type.name);
    }
  }

  private declarationType(declaration: Declaration): string {
    let type = this.baseType(declaration.type);
    const bytes =
      declaration.type.kind === "string" || declaration.type.kind === "opaque";
    if (
      !bytes &&
      (declaration.fixed !== undefined || declaration.variable !== undefined)
    ) {
      type = `${type}[]`;
    }
    return declaration.optional ? `${type} | null` : type;
  }

  private maximum(bound: string | null | undefined): number {
    return bound === null || bound === undefined
      ? UNBOUNDED
      : this.value(bound);
  }

  private encodeBase(type: TypeSpec, value: string): string {
    if (type.kind === "primitive") return `writer.${type.primitive}(${value});`;
    if (this.isEnum(type)) return `writer.int(${value});`;
    if (type.kind !== "named") {
      throw new GeneratorError(`${type.kind} needs a length`);
    }
    return `encode${this.typeName(type.name)}(writer, ${value});`;
  }

  private decodeBase(type: TypeSpec): string {
    if (type.kind === "primitive") return `reader.${type.primitive}()`;
    if (this.isEnum(type)) return "reader.int()";
    if (type.kind !== "named") {
      throw new GeneratorError(`${type.kind} needs a length`);
    }
    return `decode${this.typeName(type.name)}(reader)`;
  }

  private encodeDeclaration(declaration: Declaration, value: string): string {
    const { type, fixed, variable } = declaration;
    let statement: string;
    if (type.kind === "string") {
      statement = `writer.string(${value}, ${this.maximum(variable)});`;
    } else if (type.kind === "opaque" && fixed !== undefined) {
      statement = `writer.fixedOpaque(${value}, ${this.value(fixed)});`;
    } else if (type.kind === "opaque") {
      statement = `writer.opaque(${value}, ${this.maximum(variable)});`;
    } else if (fixed !== undefined) {
      const length = this.value(fixed);
      statement = [
        `if (${value}.length !== ${length}) {`,
        `throw new XdrEncodeError(\`${declaration.name} needs ${length} elements, got \${${value}.length}\`);`,
        `}`,
        `for (const item of ${value}) ${this.encodeBase(type, "item")}`,
      ].join("\n");
    } else if (variable !== undefined) {
      statement = [
        `writer.arrayLength(${value}.length, ${this.maximum(variable)});`,
        `for (const item of ${value}) ${this.encodeBase(type, "item")}`,
      ].join("\n");
    } else {
      statement = this.encodeBase(type, value);
    }
    if (!declaration.optional) return statement;
    return [
      `if (${value} === null) {`,
      "writer.bool(false);",
      "} else {",
      "writer.bool(true);",
      statement,
      "}",
    ].join("\n");
  }

  private decodeDeclaration(declaration: Declaration): string {
    const { type, fixed, variable } = declaration;
    let expression: string;
    if (type.kind === "string") {
      expression = `reader.string(${this.maximum(variable)})`;
    } else if (type.kind === "opaque" && fixed !== undefined) {
      expression = `reader.fixedOpaque(${this.value(fixed)})`;
    } else if (type.kind === "opaque") {
      expression = `reader.opaque(${this.maximum(variable)})`;
    } else if (fixed !== undefined) {
      expression = `Array.from({ length: ${this.value(fixed)} }, () => ${this.decodeBase(type)})`;
    } else if (variable !== undefined) {
      expression = `Array.from({ length: reader.arrayLength(${this.maximum(variable)}) }, () => ${this.decodeBase(type)})`;
    } else {
      expression = this.decodeBase(type);
    }
    return declaration.optional
      ? `reader.bool() ? ${expression} : null`
      : expression;
  }

  // ---------- emitters ----------

  private emitDefinition(definition: Definition, envelope: boolean): string[] {
    switch (definition.kind) {
      case "const":
        return envelope || /_(PROGRAM|PROTOCOL_VERSION)$/.test(definition.name)
          ? [
              `export const ${definition.name} = ${this.value(definition.name)};`,
            ]
          : [];
      case "enum":
        return envelope || this.reachable.has(definition.name)
          ? [this.emitEnum(definition.name, definition.values)]
          : [];
      case "typedef":
        return this.reachable.has(definition.declaration.name)
          ? this.emitTypedef(definition.declaration)
          : [];
      case "struct":
        return this.reachable.has(definition.name)
          ? this.emitStruct(definition.name, definition.members)
          : [];
      case "union":
        return this.reachable.has(definition.name)
          ? this.emitUnion(definition)
          : [];
    }
  }

  private emitEnum(name: string, values: EnumValue[]): string {
    const keys = stripSharedPrefix(values.map((value) => value.name));
    const lines = values.map(
      (value, index) => `${keys[index]}: ${this.value(value.name)},`,
    );
    return `export const ${this.typeName(name)} = {\n${lines.join("\n")}\n} as const;`;
  }

  private emitTypedef(declaration: Declaration): string[] {
    const name = this.typeName(declaration.name);
    return [
      `export type ${name} = ${this.declarationType(declaration)};`,
      `export function encode${name}(writer: XdrWriter, value: ${name}): void {\n${this.encodeDeclaration(declaration, "value")}\n}`,
      `export function decode${name}(reader: XdrReader): ${name} {\nreturn ${this.decodeDeclaration(declaration)};\n}`,
    ];
  }

  private emitStruct(structName: string, members: Declaration[]): string[] {
    const name = this.typeName(structName);
    const fields = members.map(
      (member) => `${fieldName(member.name)}: ${this.declarationType(member)};`,
    );
    const encode = members.map((member) =>
      this.encodeDeclaration(member, `value.${fieldName(member.name)}`),
    );
    const decode = members.map(
      (member) =>
        `${fieldName(member.name)}: ${this.decodeDeclaration(member)},`,
    );
    return [
      `export interface ${name} {\n${fields.join("\n")}\n}`,
      `export function encode${name}(writer: XdrWriter, value: ${name}): void {\n${encode.join("\n")}\n}`,
      `export function decode${name}(reader: XdrReader): ${name} {\nreturn {\n${decode.join("\n")}\n};\n}`,
    ];
  }

  private emitUnion(
    definition: Extract<Definition, { kind: "union" }>,
  ): string[] {
    const name = this.typeName(definition.name);
    const { discriminant, cases, defaultCase } = definition;
    const discriminantType = discriminant.type;
    const integral =
      (discriminantType.kind === "primitive" &&
        (discriminantType.primitive === "int" ||
          discriminantType.primitive === "uint")) ||
      this.isEnum(discriminantType);
    if (!integral || discriminant.optional || discriminant.fixed) {
      throw new GeneratorError(
        `${definition.name}: unsupported union discriminant`,
      );
    }
    const tag = fieldName(discriminant.name);
    const arms = cases.map((arm) => ({
      values: arm.values.map((value) => this.value(value)),
      declaration: arm.declaration,
    }));
    const armType = (tagType: string, declaration: Declaration | null) =>
      declaration
        ? `{ ${tag}: ${tagType}; value: ${this.declarationType(declaration)} }`
        : `{ ${tag}: ${tagType} }`;
    const variants = arms.map((arm) =>
      armType(arm.values.join(" | "), arm.declaration),
    );
    if (defaultCase !== undefined) {
      variants.push(armType("number", defaultCase));
    }
    // A default arm keeps `value` from narrowing, so its arms need a cast.
    const narrowed = (declaration: Declaration): string =>
      defaultCase === undefined
        ? "value.value"
        : `(value as { value: ${this.declarationType(declaration)} }).value`;
    const encodeArm = (declaration: Declaration | null): string =>
      declaration
        ? `${this.encodeDeclaration(declaration, narrowed(declaration))}\nreturn;`
        : "return;";
    const encodeCases = arms.map(
      (arm) =>
        `${arm.values.map((value) => `case ${value}:`).join("\n")}\n${encodeArm(arm.declaration)}`,
    );
    const decodeArm = (declaration: Declaration | null): string =>
      declaration
        ? `return { ${tag}, value: ${this.decodeDeclaration(declaration)} };`
        : `return { ${tag} };`;
    const decodeCases = arms.map(
      (arm) =>
        `${arm.values.map((value) => `case ${value}:`).join("\n")}\n${decodeArm(arm.declaration)}`,
    );
    const encodeDefault =
      defaultCase === undefined
        ? `throw new XdrEncodeError(\`${definition.name}: unknown ${tag} \${(value as { ${tag}: number }).${tag}}\`);`
        : encodeArm(defaultCase);
    const decodeDefault =
      defaultCase === undefined
        ? `throw new XdrDecodeError(\`${definition.name}: unknown ${tag} \${${tag}}\`);`
        : decodeArm(defaultCase);
    return [
      `export type ${name} = ${variants.map((variant) => `\n| ${variant}`).join("")};`,
      [
        `export function encode${name}(writer: XdrWriter, value: ${name}): void {`,
        this.encodeBase(discriminantType, `value.${tag}`),
        `switch (value.${tag}) {`,
        ...encodeCases,
        `default:\n${encodeDefault}`,
        "}",
        "}",
      ].join("\n"),
      [
        `export function decode${name}(reader: XdrReader): ${name} {`,
        `const ${tag} = ${this.decodeBase(discriminantType)};`,
        `switch (${tag}) {`,
        ...decodeCases,
        `default:\n${decodeDefault}`,
        "}",
        "}",
      ].join("\n"),
    ];
  }

  private emitProgram(program: Program): string[] {
    const upper = program.prefix.toUpperCase();
    const pascalPrefix = pascal(program.prefix);
    const identity = (procedure: Procedure): string[] => [
      `program: ${upper}_PROGRAM,`,
      `version: ${upper}_PROTOCOL_VERSION,`,
      `number: ${procedure.number},`,
      `name: "${procedure.name}",`,
    ];
    const since = (procedure: Procedure): string =>
      `since: ${procedure.since === null ? "null" : `"${procedure.since}"`},`;
    const calls = program.procedures.filter((procedure) => !procedure.message);
    const messages = program.procedures.filter(
      (procedure) => procedure.message,
    );
    const blocks: string[] = [];
    blocks.push(
      `export const ${program.prefix}Procedures = {\n${calls
        .map((procedure) =>
          [
            `${procedure.key}: {`,
            ...identity(procedure),
            `stream: "${procedure.stream}",`,
            since(procedure),
            "},",
          ].join("\n"),
        )
        .join("\n")}\n} as const satisfies Record<string, ProcedureInfo>;`,
    );
    blocks.push(
      `export const ${program.prefix}Events = {\n${messages
        .map((procedure) =>
          [
            `${procedure.key}: {`,
            ...identity(procedure),
            since(procedure),
            `decode: decode${this.typeName(procedure.message!)},`,
            "},",
          ].join("\n"),
        )
        .join("\n")}\n} as const satisfies Record<string, EventInfo<unknown>>;`,
    );
    const methods = calls.map((procedure) => {
      const args = procedure.args ? this.typeName(procedure.args) : null;
      const ret = procedure.ret ? this.typeName(procedure.ret) : "void";
      const encode = args
        ? `(writer) => encode${args}(writer, args)`
        : "encodeNothing";
      const decode = procedure.ret ? `decode${ret}` : "decodeNothing";
      const optionsType =
        procedure.stream === "none" ? "CallOptions" : "StreamCallOptions";
      const parameters = `${args ? `args: ${args}, ` : ""}options?: ${optionsType}`;
      const table = `${program.prefix}Procedures.${procedure.key}`;
      const origin = procedure.api ? ` (${procedure.api})` : "";
      const version =
        procedure.since === null
          ? "part of the protocol handshake"
          : `since libvirt ${procedure.since}`;
      const note = PROCEDURE_NOTES[procedure.name];
      const doc = [
        `/**`,
        ` * ${procedure.name}${origin}, ${version}.`,
        ...(note ? [" *", ` * ${note}`] : []),
        " */",
      ].join("\n");
      if (procedure.stream === "none") {
        return `${doc}\n${procedure.key}(${parameters}): Promise<${ret}> {\nreturn this.#transport.call(${table}, ${encode}, ${decode}, options);\n}`;
      }
      const streamType = {
        read: "Readable",
        write: "Writable",
        duplex: "Duplex",
      }[procedure.stream];
      return `${doc}\n${procedure.key}(${parameters}): Promise<{ ret: ${ret}; stream: ${streamType} }> {\nreturn this.#transport.callStream(${table}, ${encode}, ${decode}, options);\n}`;
    });
    blocks.push(
      [
        `/** One method per allowlisted ${upper} procedure, over a transport that owns the connection. */`,
        `export class ${pascalPrefix}Calls {`,
        "readonly #transport: ProcedureTransport;",
        "",
        "constructor(transport: ProcedureTransport) {",
        "this.#transport = transport;",
        "}",
        "",
        methods.join("\n\n"),
        "}",
      ].join("\n"),
    );
    return blocks;
  }

  protocolFile(header: string): string {
    const blocks: string[] = [];
    for (const { definition, envelope } of this.definitions) {
      if (envelope) {
        if (definition.kind === "typedef")
          this.reach(definition.declaration.name);
        else if (definition.kind !== "const") this.reach(definition.name);
      }
    }
    for (const { definition, envelope } of this.definitions) {
      blocks.push(...this.emitDefinition(definition, envelope));
    }
    blocks.push(...PROCEDURE_TYPES);
    const programBlocks = this.programs.flatMap((program) =>
      this.emitProgram(program),
    );
    const body = [...blocks, ...programBlocks];
    const text = body.join("\n\n");
    if (/\bencodeNothing\b/.test(text))
      body.push("function encodeNothing(): void {}");
    if (/\bdecodeNothing\b/.test(text))
      body.push("function decodeNothing(): void {}");
    const errors = ["XdrDecodeError", "XdrEncodeError"].filter((name) =>
      text.includes(`new ${name}(`),
    );
    const imports = [
      `import type { Duplex, Readable, Writable } from "node:stream";`,
      `import { ${[...errors, "type XdrReader", "type XdrWriter"].join(", ")} } from "../xdr";`,
    ];
    return `${header}\n${imports.join("\n")}\n\n${body.join("\n\n")}\n`;
  }

  constantsFile(header: string): string {
    const groups = new Map<string, { name: string; value: number }[]>();
    for (const entry of this.api.enums) {
      if (entry.name.endsWith("_LAST")) continue;
      const group = groups.get(entry.type) ?? [];
      group.push(entry);
      groups.set(entry.type, group);
    }
    const blocks = [...groups].map(([type, members]) => {
      const sorted = [...members].sort(
        (left, right) =>
          left.value - right.value || left.name.localeCompare(right.name),
      );
      const keys = stripSharedPrefix(sorted.map((member) => member.name));
      const lines = sorted.map(
        (member, index) => `${keys[index]}: ${member.value},`,
      );
      return `/** ${type} */\nexport const ${constantGroupName(type)} = {\n${lines.join("\n")}\n} as const;`;
    });
    return `${header}\n${blocks.join("\n\n")}\n`;
  }
}

const PROCEDURE_TYPES = [
  `export type StreamKind = "none" | "read" | "write" | "duplex";`,
  `export interface ProcedureInfo {
readonly program: number;
readonly version: number;
readonly number: number;
readonly name: string;
readonly stream: StreamKind;
/** The libvirt release that introduced the procedure; null for handshake procedures. */
readonly since: string | null;
}`,
  `export interface EventInfo<T> {
readonly program: number;
readonly version: number;
readonly number: number;
readonly name: string;
readonly since: string | null;
readonly decode: (reader: XdrReader) => T;
}`,
  `export interface CallOptions {
readonly signal?: AbortSignal;
}`,
  `export interface StreamCallOptions extends CallOptions {
/**
 * Opens a read stream on a connection that has other pending calls, open
 * streams or event subscriptions. A download pauses the whole connection
 * while its reader is slow, so read streams are refused there by default.
 */
readonly allowSharedConnection?: boolean;
}`,
  `export interface ProcedureStreams {
read: Readable;
write: Writable;
duplex: Duplex;
}`,
  `/** Sends one call and decodes its reply; implemented by the connection. */
export interface ProcedureTransport {
call<R>(
procedure: ProcedureInfo & { readonly stream: "none" },
encode: (writer: XdrWriter) => void,
decode: (reader: XdrReader) => R,
options?: CallOptions,
): Promise<R>;
callStream<R, K extends keyof ProcedureStreams>(
procedure: ProcedureInfo & { readonly stream: K },
encode: (writer: XdrWriter) => void,
decode: (reader: XdrReader) => R,
options?: StreamCallOptions,
): Promise<{ ret: R; stream: ProcedureStreams[K] }>;
}`,
];

function programPrefixOf(
  definitions: Definition[],
  source: ProtocolSource,
): string {
  const procedures = definitions.filter(
    (definition) =>
      definition.kind === "enum" && /_procedure$/.test(definition.name),
  );
  if (procedures.length !== 1) {
    throw new GeneratorError(
      `${source.file}: expected one <program>_procedure enum`,
    );
  }
  const prefix = procedures[0]!.kind === "enum" ? procedures[0]!.name : "";
  return prefix.replace(/_procedure$/, "");
}

/** `remote_domain_get_xml_desc_args` to `DomainGetXmlDescArgs`, `virNetMessageHeader` to `NetMessageHeader`. */
function typeNameOf(name: string, prefix: string | null): string {
  if (/^vir[A-Z]/.test(name)) return name.slice(3);
  if (!prefix || !name.startsWith(`${prefix}_`)) return pascal(name);
  const short = pascal(name.slice(prefix.length + 1));
  return GLOBAL_NAMES.has(short) ? pascal(name) : short;
}

/** Names that would shadow a JavaScript global, e.g. `remote_string` or `remote_error`. */
const GLOBAL_NAMES = new Set([
  "Array",
  "Boolean",
  "Date",
  "Error",
  "Function",
  "Map",
  "Number",
  "Object",
  "Promise",
  "Set",
  "String",
  "Symbol",
]);

/** `virDomainState` to `DomainState`. */
const constantGroupName = (type: string): string =>
  /^vir[A-Z]/.test(type) ? type.slice(3) : pascal(type);

const exportedNames = (text: string): string[] =>
  [
    ...text.matchAll(/^export (?:const|type|interface|function|class) (\w+)/gm),
  ].map((match) => match[1]!);

/**
 * Lists the envelope files and allowlisted procedures whose wire encoding
 * differs between two protocol versions. Procedures allowlisted only in
 * `after` are not changes.
 */
export function encodingChanges(
  before: Omit<GeneratorInput, "prettier">,
  after: Omit<GeneratorInput, "prettier">,
): string[] {
  const old = new Generator(before).encodings();
  const current = new Generator(after).encodings();
  return [...current]
    .filter(([name, wire]) => old.has(name) && old.get(name) !== wire)
    .map(([name]) => name)
    .sort();
}

export async function generate(
  input: GeneratorInput,
): Promise<GeneratedFile[]> {
  const generator = new Generator(input);
  const header = [
    `// Generated by scripts/generate.mts from libvirt ${input.libvirtVersion}. Do not edit.`,
    "// Derived from libvirt's protocol definitions and API description,",
    "// Copyright Red Hat, Inc. and the libvirt contributors, LGPL-2.1-or-later.",
    "// Regenerate with `pnpm --filter @rebroid/libvirt-rpc generate`.",
    "",
  ].join("\n");
  const files = [
    { path: "protocol.ts", text: generator.protocolFile(header) },
    { path: "constants.ts", text: generator.constantsFile(header) },
  ];
  const seen = new Map<string, string>();
  for (const file of files) {
    for (const name of exportedNames(file.text)) {
      const other = seen.get(name);
      if (other) {
        throw new GeneratorError(
          `${name} is exported twice (${other} and ${file.path})`,
        );
      }
      seen.set(name, file.path);
    }
  }
  return Promise.all(
    files.map(async (file) => ({
      path: file.path,
      text: await format(file.text, {
        ...input.prettier,
        parser: "typescript",
      }),
    })),
  );
}
