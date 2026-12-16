// Recursive-descent parser for the rpcgen dialect of XDR used by libvirt's
// .x files. Anything outside that dialect is an error, so a new construct is
// noticed instead of being mis-encoded.

type Primitive =
  "int" | "uint" | "hyper" | "uhyper" | "float" | "double" | "bool";

export type TypeSpec =
  | { kind: "primitive"; primitive: Primitive }
  /** A signed `char`: four bytes on the wire like `int`, a byte of text in a fixed array. */
  | { kind: "char" }
  | { kind: "string" }
  | { kind: "opaque" }
  | { kind: "named"; name: string };

/** A bound is a number literal or a constant name; null means unbounded. */
export type Declaration = {
  name: string;
  type: TypeSpec;
  optional: boolean;
  fixed?: string;
  variable?: string | null;
};

export type EnumValue = { name: string; value: string; comment?: string };

type UnionCase = { values: string[]; declaration: Declaration | null };

export type Definition =
  | { kind: "const"; name: string; value: string }
  | { kind: "typedef"; declaration: Declaration }
  | { kind: "enum"; name: string; values: EnumValue[] }
  | { kind: "struct"; name: string; members: Declaration[] }
  | {
      kind: "union";
      name: string;
      discriminant: Declaration;
      cases: UnionCase[];
      defaultCase?: Declaration | null;
    };

type Token = {
  kind: "identifier" | "number" | "punctuation" | "comment";
  text: string;
  line: number;
};

class ProtocolSyntaxError extends Error {
  override name = "ProtocolSyntaxError";
}

const PUNCTUATION = new Set(["{", "}", "[", "]", "<", ">", "(", ")"]);
for (const character of [";", ":", "=", ",", "*"]) PUNCTUATION.add(character);

function tokenize(source: string, file: string): Token[] {
  const tokens: Token[] = [];
  let line = 1;
  let index = 0;
  const fail = (message: string): never => {
    throw new ProtocolSyntaxError(`${file}:${line}: ${message}`);
  };
  while (index < source.length) {
    const character = source[index]!;
    const atLineStart = index === 0 || source[index - 1] === "\n";
    if (character === "%" && atLineStart) {
      // Pass-through C for rpcgen; it has no meaning for the wire format.
      while (index < source.length && source[index] !== "\n") index += 1;
    } else if (character === "\n") {
      line += 1;
      index += 1;
    } else if (/\s/.test(character)) {
      index += 1;
    } else if (source.startsWith("/*", index)) {
      const end = source.indexOf("*/", index + 2);
      if (end === -1) fail("unterminated comment");
      const text = source.slice(index, end + 2);
      tokens.push({ kind: "comment", text, line });
      line += text.split("\n").length - 1;
      index = end + 2;
    } else if (/[A-Za-z_]/.test(character)) {
      const match = /^[A-Za-z_][A-Za-z0-9_]*/.exec(source.slice(index))!;
      tokens.push({ kind: "identifier", text: match[0], line });
      index += match[0].length;
    } else if (/[-0-9]/.test(character)) {
      const match = /^-?(?:0x[0-9a-fA-F]+|[0-9]+)/.exec(source.slice(index));
      if (!match) fail(`invalid number`);
      tokens.push({ kind: "number", text: match![0], line });
      index += match![0].length;
    } else if (PUNCTUATION.has(character)) {
      tokens.push({ kind: "punctuation", text: character, line });
      index += 1;
    } else {
      fail(`unexpected character ${JSON.stringify(character)}`);
    }
  }
  return tokens;
}

class Parser {
  private index = 0;
  private lastComment: string | undefined;
  private readonly tokens: Token[];
  private readonly file: string;

  constructor(tokens: Token[], file: string) {
    this.tokens = tokens;
    this.file = file;
  }

  parse(): Definition[] {
    const definitions: Definition[] = [];
    while (this.peek()) definitions.push(this.definition());
    return definitions;
  }

  private fail(message: string): never {
    const token = this.tokens[Math.min(this.index, this.tokens.length - 1)];
    throw new ProtocolSyntaxError(
      `${this.file}:${token?.line ?? 1}: ${message}`,
    );
  }

  private peek(): Token | undefined {
    while (this.tokens[this.index]?.kind === "comment") {
      this.lastComment = this.tokens[this.index]!.text;
      this.index += 1;
    }
    return this.tokens[this.index];
  }

  private next(): Token {
    const token = this.peek();
    if (!token) this.fail("unexpected end of file");
    this.index += 1;
    return token!;
  }

  private identifier(): string {
    const token = this.next();
    if (token.kind !== "identifier") {
      this.fail(`expected a name, got ${token.text}`);
    }
    return token.text;
  }

  /** A number literal or a constant name. */
  private value(): string {
    const token = this.next();
    if (token.kind !== "identifier" && token.kind !== "number") {
      this.fail(`expected a value, got ${token.text}`);
    }
    return token.text;
  }

  private expect(text: string): void {
    const token = this.next();
    if (token.text !== text) this.fail(`expected ${text}, got ${token.text}`);
  }

  private accept(text: string): boolean {
    if (this.peek()?.text !== text) return false;
    this.index += 1;
    return true;
  }

  private definition(): Definition {
    const keyword = this.next().text;
    let definition: Definition;
    if (keyword === "const") {
      const name = this.identifier();
      this.expect("=");
      definition = { kind: "const", name, value: this.value() };
    } else if (keyword === "typedef") {
      definition = { kind: "typedef", declaration: this.declaration() };
    } else if (keyword === "enum") {
      definition = {
        kind: "enum",
        name: this.identifier(),
        values: this.enumBody(),
      };
    } else if (keyword === "struct") {
      definition = {
        kind: "struct",
        name: this.identifier(),
        members: this.structBody(),
      };
    } else if (keyword === "union") {
      definition = this.union();
    } else {
      this.fail(`unsupported definition ${keyword}`);
    }
    this.expect(";");
    return definition!;
  }

  private enumBody(): EnumValue[] {
    this.expect("{");
    const values: EnumValue[] = [];
    do {
      this.lastComment = undefined;
      const name = this.identifier();
      const comment = this.lastComment;
      this.expect("=");
      values.push({ name, value: this.value(), comment });
    } while (this.accept(","));
    this.expect("}");
    return values;
  }

  private structBody(): Declaration[] {
    this.expect("{");
    const members: Declaration[] = [];
    while (!this.accept("}")) {
      members.push(this.declaration());
      this.expect(";");
    }
    if (members.length === 0) this.fail("empty struct");
    return members;
  }

  private union(): Definition {
    const name = this.identifier();
    this.expect("switch");
    this.expect("(");
    const discriminant = this.declaration();
    this.expect(")");
    this.expect("{");
    const cases: UnionCase[] = [];
    let defaultCase: Declaration | null | undefined;
    while (!this.accept("}")) {
      if (this.accept("default")) {
        this.expect(":");
        defaultCase = this.armDeclaration();
        continue;
      }
      const values: string[] = [];
      while (this.accept("case")) {
        values.push(this.value());
        this.expect(":");
      }
      if (values.length === 0) this.fail("expected case or default");
      cases.push({ values, declaration: this.armDeclaration() });
    }
    return { kind: "union", name, discriminant, cases, defaultCase };
  }

  private armDeclaration(): Declaration | null {
    const declaration = this.accept("void") ? null : this.declaration();
    this.expect(";");
    return declaration;
  }

  private typeSpec(): TypeSpec {
    const name = this.identifier();
    switch (name) {
      case "unsigned": {
        // rpcgen: bare `unsigned` is `unsigned int`; char and short are four bytes.
        const size = this.peek()?.text;
        if (size === "hyper") {
          this.index += 1;
          return { kind: "primitive", primitive: "uhyper" };
        }
        if (size === "int" || size === "char" || size === "short") {
          this.index += 1;
        }
        return { kind: "primitive", primitive: "uint" };
      }
      case "char":
        return { kind: "char" };
      case "int":
      case "short":
        return { kind: "primitive", primitive: "int" };
      case "hyper":
      case "float":
      case "double":
      case "bool":
        return { kind: "primitive", primitive: name };
      case "string":
      case "opaque":
        return { kind: name };
      case "long":
      case "quadruple":
      case "void":
      case "enum":
      case "union":
        return this.fail(`unsupported type ${name}`);
      case "struct":
        return { kind: "named", name: this.identifier() };
      default:
        return { kind: "named", name };
    }
  }

  private declaration(): Declaration {
    const type = this.typeSpec();
    const optional = this.accept("*");
    const name = this.identifier();
    const declaration: Declaration = { name, type, optional };
    if (this.accept("[")) {
      declaration.fixed = this.value();
      this.expect("]");
    } else if (this.accept("<")) {
      declaration.variable = this.peek()?.text === ">" ? null : this.value();
      this.expect(">");
    }
    if (type.kind === "string" && declaration.variable === undefined) {
      this.fail(`string ${name} needs <>`);
    }
    if (
      type.kind === "opaque" &&
      declaration.fixed === undefined &&
      declaration.variable === undefined
    ) {
      this.fail(`opaque ${name} needs [] or <>`);
    }
    if (
      optional &&
      (declaration.fixed !== undefined || declaration.variable !== undefined)
    ) {
      this.fail(`optional array ${name} is not supported`);
    }
    return declaration;
  }
}

export function parseProtocol(source: string, file: string): Definition[] {
  return new Parser(tokenize(source, file), file).parse();
}
