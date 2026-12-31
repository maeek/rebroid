// Writes src/keyboard/layouts/*.ts from xkeyboard-config's symbol files.
//
//   node scripts/generate-keyboard-layouts.mts \
//     --xkb <xkeyboard-config directory> \
//     --keysyms <path to X11/keysymdef.h> \
//     --compose <path to libX11's nls/en_US.UTF-8/Compose.pre>
//
// The sources are downloaded by hand and stay out of the repository. The
// xkeyboard-config symbols are MIT-licensed, as are keysymdef.h (xorgproto)
// and the Compose table (libX11); THIRD_PARTY_NOTICES.md records them.
//
// For each layout the script resolves the default variant (with the `pc` base
// that supplies Space, Enter and Tab) for group 1, maps every key of the
// main block to its KeyboardEvent.code, and turns the levels into modifiers:
// level 2 is Shift, level 3 AltGr (the layout must put ISO_Level3_Shift on
// the right Alt key) and level 4 both. A character no key types directly is
// added as a dead-key sequence when libX11's Compose table composes it from
// a dead key the layout has and a character the layout types.

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { format, resolveConfig } from "prettier";
import { mainKeys, rowModifiers } from "../src/keyboard/main-keys.ts";

type Merge = "override" | "augment" | "replace";

interface KeyDefinition {
  type: string | null;
  /** Keysym names by level, null for NoSymbol. */
  levels: (string | null)[];
}

/** A layout's output id and where in xkeyboard-config it comes from. */
const layouts = [
  { id: "us", file: "us", variant: "basic" },
  { id: "gb", file: "gb", variant: "basic" },
  { id: "de", file: "de", variant: "basic" },
  { id: "fr", file: "fr", variant: "basic" },
  { id: "es", file: "es", variant: "basic" },
  { id: "it", file: "it", variant: "basic" },
  { id: "pl", file: "pl", variant: "basic" },
  { id: "se", file: "se", variant: "basic" },
  { id: "ch-de", file: "ch", variant: "basic" },
] as const;

/** xkb key name to KeyboardEvent.code, in the order that breaks ties between two keys typing the same character. */
const keyCodes: readonly (readonly [string, string])[] = [
  ["TLDE", "Backquote"],
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(
    (n) => [`AE${String(n).padStart(2, "0")}`, `Digit${n % 10}`] as const,
  ),
  ["AE11", "Minus"],
  ["AE12", "Equal"],
  ...[..."QWERTYUIOP"].map(
    (letter, index) =>
      [`AD${String(index + 1).padStart(2, "0")}`, `Key${letter}`] as const,
  ),
  ["AD11", "BracketLeft"],
  ["AD12", "BracketRight"],
  ...[..."ASDFGHJKL"].map(
    (letter, index) =>
      [`AC${String(index + 1).padStart(2, "0")}`, `Key${letter}`] as const,
  ),
  ["AC10", "Semicolon"],
  ["AC11", "Quote"],
  ["BKSL", "Backslash"],
  ["LSGT", "IntlBackslash"],
  ...[..."ZXCVBNM"].map(
    (letter, index) =>
      [`AB${String(index + 1).padStart(2, "0")}`, `Key${letter}`] as const,
  ),
  ["AB08", "Comma"],
  ["AB09", "Period"],
  ["AB10", "Slash"],
  ["SPCE", "Space"],
  ["RTRN", "Enter"],
  ["TAB", "Tab"],
];

/** Key names that mean the same key. `<AC12>` is the key left of Enter on an ISO board, the same scancode as `<BKSL>`. */
const keyAliases = new Map([["AC12", "BKSL"]]);

/** Modifiers per level: [shift, altGr], or null when the level is not reachable by Shift and AltGr alone. */
type LevelModifiers = readonly (readonly [boolean, boolean] | null)[];

const none = [false, false] as const;
const shift = [true, false] as const;
const altGr = [false, true] as const;
const both = [true, true] as const;

const typeLevels: Readonly<Record<string, LevelModifiers>> = {
  ONE_LEVEL: [none],
  TWO_LEVEL: [none, shift],
  ALPHABETIC: [none, shift],
  THREE_LEVEL: [none, shift, altGr],
  FOUR_LEVEL: [none, shift, altGr, both],
  FOUR_LEVEL_ALPHABETIC: [none, shift, altGr, both],
  FOUR_LEVEL_SEMIALPHABETIC: [none, shift, altGr, both],
  FOUR_LEVEL_MIXED_KEYPAD: [none, shift, altGr, both],
  FOUR_LEVEL_PLUS_LOCK: [none, shift, altGr, both],
  EIGHT_LEVEL: [none, shift, altGr, both],
  EIGHT_LEVEL_ALPHABETIC: [none, shift, altGr, both],
  EIGHT_LEVEL_SEMIALPHABETIC: [none, shift, altGr, both],
  EIGHT_LEVEL_LEVEL_FIVE_LOCK: [none, shift, altGr, both],
  // Shift lifts the level only on a layout where caps lock does not; the keys
  // that use it here have the same symbol on both levels.
  SEPARATE_CAPS_AND_SHIFT_ALPHABETIC: [none, shift],
  PC_SUPER_LEVEL2: [none],
};

// ---- reading symbol files ----

const stripComments = (text: string): string =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "")
    .replace(/^\s*#.*$/gm, "");

/** The body of the named `xkb_symbols` block of a file; "default" picks the one marked default. */
const symbolsBlock = (
  text: string,
  name: string,
): { body: string } | undefined => {
  const source = stripComments(text);
  const header = /(^|\n)([^\n]*?)xkb_symbols\s+"([^"]+)"\s*\{/g;
  for (const match of source.matchAll(header)) {
    if (match[3] !== name) continue;
    const start = (match.index ?? 0) + match[0].length;
    let depth = 1;
    let end = start;
    while (end < source.length && depth > 0) {
      const char = source[end];
      if (char === "{") depth += 1;
      if (char === "}") depth -= 1;
      end += 1;
    }
    return { body: source.slice(start, end - 1) };
  }
  return undefined;
};

/** Splits at top-level occurrences of `separator`, ignoring those inside braces, brackets, parentheses and quotes. */
const splitTopLevel = (text: string, separator: string): string[] => {
  const parts: string[] = [];
  let depth = 0;
  let quoted = false;
  let current = "";
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    if (!quoted) {
      if ("{[(".includes(char)) depth += 1;
      if ("}])".includes(char)) depth -= 1;
      if (char === separator && depth === 0) {
        parts.push(current);
        current = "";
        continue;
      }
    }
    current += char;
  }
  if (current.trim() !== "") parts.push(current);
  return parts.map((part) => part.trim()).filter((part) => part !== "");
};

const parseSymbolList = (text: string): (string | null)[] =>
  splitTopLevel(text.replace(/^\[|\]$/g, ""), ",").map((entry) => {
    // `{ a, b }` gives a level several symbols; no layout here depends on it.
    const symbol = entry.startsWith("{")
      ? (entry.slice(1, -1).split(",")[0]?.trim() ?? "")
      : entry;
    return symbol === "NoSymbol" || symbol === "" ? null : symbol;
  });

/** Group 1 of a `key <NAME> { ... }` body. */
const parseKeyBody = (body: string, defaultType: string | null) => {
  let type = defaultType;
  let levels: (string | null)[] | null = null;
  for (const item of splitTopLevel(body, ",")) {
    const typeMatch = /^type(?:\[\s*group1\s*\])?\s*=\s*"([^"]+)"$/i.exec(item);
    if (typeMatch) {
      type = typeMatch[1] ?? null;
      continue;
    }
    const symbols = /^symbols\[\s*(\w+)\s*\]\s*=\s*(\[[\s\S]*\])$/i.exec(item);
    if (symbols) {
      if (symbols[1]?.toLowerCase() === "group1") {
        levels = parseSymbolList(symbols[2] ?? "");
      }
      continue;
    }
    if (item.startsWith("[") && levels === null) {
      levels = parseSymbolList(item);
    }
  }
  return { type, levels };
};

class SymbolSources {
  readonly #xkb: string;
  readonly #cache = new Map<string, string>();

  constructor(xkb: string) {
    this.#xkb = xkb;
  }

  #read(file: string): string {
    const cached = this.#cache.get(file);
    if (cached !== undefined) return cached;
    const text = readFileSync(join(this.#xkb, "symbols", file), "utf8");
    this.#cache.set(file, text);
    return text;
  }

  /** The default variant's name of a file. */
  #defaultVariant(file: string): string {
    const text = stripComments(this.#read(file));
    const match = /\bdefault\b(?:\s+\w+)*\s+xkb_symbols\s+"([^"]+)"/.exec(text);
    const name = match?.[1];
    if (name === undefined) throw new Error(`No default variant in ${file}.`);
    return name;
  }

  /** The keys an include expression such as `pc+us(basic)|level3(ralt_switch)` gives. */
  resolve(expression: string, stack: readonly string[] = []) {
    const keys = new Map<string, KeyDefinition>();
    const parts = expression.split(/([+|])/);
    let mode: Merge = "override";
    for (const part of parts) {
      if (part === "+") {
        mode = "override";
        continue;
      }
      if (part === "|") {
        mode = "augment";
        continue;
      }
      if (part.trim() === "") continue;
      const match = /^\s*([\w-]+)(?:\(([^)]+)\))?(?::(\d+))?\s*$/.exec(part);
      if (!match) throw new Error(`Cannot read include "${part}".`);
      const [, file, variant, group] = match;
      if (file === undefined) continue;
      // `ru:2` places a layout in the second group, which this script ignores.
      if (group !== undefined && group !== "1") continue;
      const included = this.resolveVariant(file, variant, stack);
      mergeKeys(keys, included, mode);
    }
    return keys;
  }

  resolveVariant(
    file: string,
    variant: string | undefined,
    stack: readonly string[],
  ): Map<string, KeyDefinition> {
    const name = variant ?? this.#defaultVariant(file);
    const id = `${file}(${name})`;
    if (stack.includes(id)) throw new Error(`Include cycle at ${id}.`);
    const block = symbolsBlock(this.#read(file), name);
    if (!block) throw new Error(`No variant ${id}.`);
    const keys = new Map<string, KeyDefinition>();
    let defaultType: string | null = null;
    // An include line needs no semicolon; give each one its own.
    const body = block.body.replace(/include\s+"[^"]+"/g, "$&;");
    for (const statement of splitTopLevel(body, ";")) {
      const include = /^include\s+"([^"]+)"$/.exec(statement);
      if (include) {
        mergeKeys(
          keys,
          this.resolve(include[1] ?? "", [...stack, id]),
          "override",
        );
        continue;
      }
      const typeDefault =
        /^key\.type(?:\[\s*group1\s*\])?\s*=\s*"([^"]+)"$/i.exec(statement);
      if (typeDefault) {
        defaultType = typeDefault[1] ?? null;
        continue;
      }
      const key =
        /^(?:(override|replace|augment)\s+)?key\s+<(\w+)>\s*\{([\s\S]*)\}$/.exec(
          statement,
        );
      if (!key) continue;
      const mode: Merge = (key[1] as Merge | undefined) ?? "override";
      const keyName = keyAliases.get(key[2] ?? "") ?? key[2] ?? "";
      const { type, levels } = parseKeyBody(key[3] ?? "", defaultType);
      mergeKeys(
        keys,
        new Map([[keyName, { type, levels: levels ?? [] }]]),
        mode,
      );
    }
    return keys;
  }
}

/** Merges `incoming` into `target`. `override` replaces level by level where the new level has a symbol, `replace` replaces the key, `augment` only fills gaps. */
const mergeKeys = (
  target: Map<string, KeyDefinition>,
  incoming: ReadonlyMap<string, KeyDefinition>,
  mode: Merge,
): void => {
  for (const [name, key] of incoming) {
    const current = target.get(name);
    if (!current || mode === "replace") {
      target.set(name, { type: key.type, levels: [...key.levels] });
      continue;
    }
    const length = Math.max(current.levels.length, key.levels.length);
    const levels: (string | null)[] = [];
    for (let index = 0; index < length; index += 1) {
      const old = current.levels[index] ?? null;
      const next = key.levels[index] ?? null;
      levels.push(mode === "augment" ? (old ?? next) : (next ?? old));
    }
    const type =
      mode === "augment"
        ? (current.type ?? key.type)
        : (key.type ?? current.type);
    target.set(name, { type, levels });
  }
};

// ---- keysyms ----

interface Keysyms {
  /** The character a keysym types, or null for a keysym that types none. */
  charOf(name: string): string | null;
}

const loadKeysyms = (path: string): Keysyms => {
  const chars = new Map<string, string>();
  const pattern =
    /^#define\s+XK_(\w+)\s+0x([0-9a-fA-F]+)\s*\/\*\(?\s*U\+([0-9A-F]{4,6})/gm;
  for (const match of readFileSync(path, "utf8").matchAll(pattern)) {
    const [, name, , code] = match;
    if (name === undefined || code === undefined) continue;
    if (!chars.has(name))
      chars.set(name, String.fromCodePoint(parseInt(code, 16)));
  }
  chars.set("Return", "\n");
  chars.set("Tab", "\t");
  return {
    charOf(name) {
      const unicode = /^U([0-9A-Fa-f]{4,6})$/.exec(name);
      if (unicode) return String.fromCodePoint(parseInt(unicode[1] ?? "", 16));
      const char = chars.get(name);
      if (char === undefined) return null;
      // Control characters other than Enter and Tab are keys, not text.
      const code = char.codePointAt(0) ?? 0;
      if ((code < 0x20 || code === 0x7f) && char !== "\n" && char !== "\t") {
        return null;
      }
      return char;
    },
  };
};

/** Two-key compositions `<dead_X> <base>` of the Compose table: dead keysym -> base keysym name -> result. */
const loadCompose = (path: string): Map<string, Map<string, string>> => {
  const table = new Map<string, Map<string, string>>();
  const line = /^<(dead_\w+)>\s+<(\w+)>\s*:\s*"((?:[^"\\]|\\.)*)"/;
  for (const text of readFileSync(path, "utf8").split("\n")) {
    const match = line.exec(text);
    if (!match) continue;
    const [, dead, base, quoted] = match;
    if (dead === undefined || base === undefined || quoted === undefined)
      continue;
    const result = quoted.replace(/\\(.)/g, "$1");
    if ([...result].length !== 1) continue;
    const bases = table.get(dead) ?? new Map<string, string>();
    bases.set(base, result);
    table.set(dead, bases);
  }
  return table;
};

// ---- building a layout ----

interface Stroke {
  code: string;
  shift: boolean;
  altGr: boolean;
  /** Position in the tie-break order. */
  rank: number;
}

/** What a stroke costs: Shift is cheaper than AltGr, which a guest may remap or lack. */
const modifierCount = (stroke: Stroke) =>
  Number(stroke.shift) + 2 * Number(stroke.altGr);

const better = (candidate: Stroke, current: Stroke | undefined): boolean =>
  current === undefined ||
  modifierCount(candidate) < modifierCount(current) ||
  (modifierCount(candidate) === modifierCount(current) &&
    candidate.rank < current.rank);

const encodeStroke = ({ code, shift: s, altGr: a }: Stroke): string =>
  `${code}${s ? "+Shift" : ""}${a ? "+AltGr" : ""}`;

const hasAlphabeticLevels = (levels: readonly (string | null)[]) => {
  const [lower, upper] = levels;
  return (
    lower !== undefined &&
    upper !== undefined &&
    lower !== null &&
    upper !== null &&
    lower.toLowerCase() === upper.toLowerCase() &&
    lower !== upper
  );
};

/** What xkbcommon assigns a key that names no type. */
const impliedType = (levels: readonly (string | null)[]): string => {
  if (levels.length <= 1) return "ONE_LEVEL";
  if (levels.length === 2) {
    return hasAlphabeticLevels(levels) ? "ALPHABETIC" : "TWO_LEVEL";
  }
  return "FOUR_LEVEL";
};

interface BuiltLayout {
  chars: Map<string, string>;
  dead: string[];
  skippedTypes: Set<string>;
}

const buildLayout = (
  sources: SymbolSources,
  keysyms: Keysyms,
  compose: ReadonlyMap<string, ReadonlyMap<string, string>>,
  file: string,
  variant: string,
): BuiltLayout => {
  const keys = sources.resolve("pc");
  mergeKeys(keys, sources.resolveVariant(file, variant, []), "override");

  // Without ISO_Level3_Shift on the right Alt key (the US layout), levels 3
  // and 4 are out of reach: the base `pc` types a few symbols there.
  const altGrAvailable = keys.get("RALT")?.levels[0] === "ISO_Level3_Shift";

  const direct = new Map<string, Stroke>();
  const byKeysym = new Map<string, Stroke>();
  const skippedTypes = new Set<string>();
  for (const [rank, [name, code]] of keyCodes.entries()) {
    const key = keys.get(name);
    if (!key) continue;
    const type = key.type ?? impliedType(key.levels);
    const modifiers = typeLevels[type];
    if (!modifiers) {
      skippedTypes.add(type);
      continue;
    }
    for (const [index, keysym] of key.levels.entries()) {
      const level = modifiers[index];
      if (keysym === null || !level) continue;
      if (level[1] && !altGrAvailable) continue;
      const stroke: Stroke = { code, shift: level[0], altGr: level[1], rank };
      if (better(stroke, byKeysym.get(keysym))) byKeysym.set(keysym, stroke);
      const char = keysyms.charOf(keysym);
      if (char !== null && better(stroke, direct.get(char))) {
        direct.set(char, stroke);
      }
    }
  }

  const chars = new Map<string, string>();
  for (const [char, stroke] of direct) chars.set(char, encodeStroke(stroke));

  const dead: string[] = [];
  const sequences = new Map<string, { strokes: Stroke[]; cost: number }>();
  for (const [deadName, bases] of compose) {
    const deadStroke = byKeysym.get(deadName);
    if (!deadStroke) continue;
    dead.push(deadName);
    for (const [baseName, result] of bases) {
      if (direct.has(result)) continue;
      const baseChar = keysyms.charOf(baseName);
      const baseStroke = baseName.startsWith("dead_")
        ? byKeysym.get(baseName)
        : baseChar === null
          ? undefined
          : direct.get(baseChar);
      if (!baseStroke) continue;
      // A letter's own case must survive: `<dead_x> <E>` needs Shift on the key.
      const cost = modifierCount(deadStroke) + modifierCount(baseStroke);
      const known = sequences.get(result);
      if (!known || cost < known.cost) {
        sequences.set(result, { strokes: [deadStroke, baseStroke], cost });
      }
    }
  }
  for (const [result, { strokes }] of sequences) {
    chars.set(result, strokes.map(encodeStroke).join(" "));
  }
  return { chars, dead: dead.sort(), skippedTypes };
};

// ---- output ----

const camel = (id: string) =>
  id.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase());

const sourceVersion = (xkb: string): string => {
  const meson = readFileSync(join(xkb, "meson.build"), "utf8");
  const match = /version:\s*'([\d.]+)'/.exec(meson);
  if (!match?.[1]) throw new Error("Cannot read the xkeyboard-config version.");
  return match[1];
};

/** Escapes what an editor shows badly or not at all: combining marks and special spaces. */
const literal = (text: string): string =>
  JSON.stringify(text).replace(
    /(?! )[\p{M}\p{Z}\p{Cf}]/gu,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );

const record = (entries: Iterable<readonly [string, string]>): string =>
  `{${[...entries].map(([key, value]) => `${literal(key)}: ${literal(value)}`).join(",\n")}}`;

/** Sorts the characters of a layout into what `KeyboardLayoutData` has. */
const sortedOut = (chars: ReadonlyMap<string, string>) => {
  const rows = rowModifiers.map(() => mainKeys.map(() => " "));
  const dead = new Map<string, string>();
  const other: [string, string][] = [];
  const directChars = new Map(
    [...chars].map(([char, strokes]) => [strokes, char]),
  );
  const ordered = [...chars].sort(
    ([a], [b]) => (a.codePointAt(0) ?? 0) - (b.codePointAt(0) ?? 0),
  );
  for (const [char, strokes] of ordered) {
    const [first = "", second] = strokes.split(" ");
    if (second !== undefined) {
      const base = directChars.get(second);
      if (base === undefined) other.push([char, strokes]);
      else dead.set(first, `${dead.get(first) ?? ""}${base}${char}`);
      continue;
    }
    const code = first.split("+")[0] ?? "";
    const row = rowModifiers.findIndex(
      (modifiers) => `${code}${modifiers}` === first,
    );
    const key = mainKeys.indexOf(code);
    if (key < 0) other.push([char, strokes]);
    else rows[row][key] = char;
  }
  return {
    rows: rows.map((row) => row.join("").trimEnd()).filter(Boolean),
    dead,
    other,
  };
};

const render = (
  id: string,
  file: string,
  variant: string,
  version: string,
  layout: BuiltLayout,
): string => {
  const { rows, dead, other } = sortedOut(layout.chars);
  return `// Generated by scripts/generate-keyboard-layouts.mts from xkeyboard-config ${version} (MIT, see THIRD_PARTY_NOTICES.md). Do not edit.
import type { KeyboardLayoutData } from "../types";

/** xkb \`${file}(${variant})\`, group 1. */
export const ${camel(id)}Layout = {
  id: ${JSON.stringify(id)},
  rows: [${rows.map(literal).join(", ")}],
  dead: ${record(dead)},
  other: ${record(other)},
} as const satisfies KeyboardLayoutData;
`;
};

const argument = (name: string): string => {
  const index = process.argv.indexOf(`--${name}`);
  const value = process.argv[index + 1];
  if (index < 0 || value === undefined) {
    throw new Error(
      `Usage: generate-keyboard-layouts.mts --xkb <dir> --keysyms <keysymdef.h> --compose <Compose.pre>`,
    );
  }
  return resolve(value);
};

const main = async () => {
  const xkb = argument("xkb");
  const sources = new SymbolSources(xkb);
  const keysyms = loadKeysyms(argument("keysyms"));
  const compose = loadCompose(argument("compose"));
  const version = sourceVersion(xkb);
  const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const output = join(packageRoot, "src/keyboard/layouts");
  rmSync(output, { recursive: true, force: true });
  mkdirSync(output, { recursive: true });
  const options = {
    ...(await resolveConfig(join(output, "x.ts"))),
    parser: "typescript" as const,
  };
  for (const { id, file, variant } of layouts) {
    const layout = buildLayout(sources, keysyms, compose, file, variant);
    if (layout.skippedTypes.size > 0) {
      console.warn(
        `${id}: skipped key types ${[...layout.skippedTypes].join(", ")}`,
      );
    }
    const text = await format(
      render(id, file, variant, version, layout),
      options,
    );
    writeFileSync(join(output, `${id}.ts`), text);
    console.log(
      `${id}: ${layout.chars.size} characters, dead keys ${layout.dead.join(" ") || "none"}`,
    );
  }
};

await main();
