// Reads the parts of libvirt-api.xml the generator needs: enum values,
// integer macros and the version that introduced each public function.

type ApiEnumValue = {
  name: string;
  type: string;
  value: number;
};

export type LibvirtApi = {
  /** Every enum value, in file order, with references resolved. */
  enums: ApiEnumValue[];
  /** Enum values and integer macros, for constants the .x files import. */
  constants: Map<string, number>;
  /** Enum value name to the libvirt release that introduced it. */
  enumVersions: Map<string, string>;
  /** Lower-cased function name to `{ name, version }`. */
  functions: Map<string, { name: string; version: string }>;
};

const ELEMENT = /<(enum|function|macro)((?:\s+[\w-]+='[^']*')*)\s*\/?>/g;
const ATTRIBUTE = /([\w-]+)='([^']*)'/g;

const attributesOf = (text: string): Map<string, string> =>
  new Map([...text.matchAll(ATTRIBUTE)].map((match) => [match[1]!, match[2]!]));

/** Evaluates the integer macros libvirt uses for buffer sizes, e.g. `(256 + 1)`. */
function evaluateMacro(raw: string): number | undefined {
  if (!/^[\s()0-9+\-*]+$/.test(raw) || !/[0-9]/.test(raw)) return undefined;
  const tokens = raw.match(/[0-9]+|[()+\-*]/g) ?? [];
  let index = 0;
  const primary = (): number => {
    const token = tokens[index++];
    if (token === "(") {
      const value = sum();
      if (tokens[index++] !== ")") throw new Error(`bad macro ${raw}`);
      return value;
    }
    if (token === undefined || !/^[0-9]+$/.test(token)) {
      throw new Error(`bad macro ${raw}`);
    }
    return Number(token);
  };
  const product = (): number => {
    let value = primary();
    while (tokens[index] === "*") {
      index += 1;
      value *= primary();
    }
    return value;
  };
  const sum = (): number => {
    let value = product();
    while (tokens[index] === "+" || tokens[index] === "-") {
      const operator = tokens[index++];
      const right = product();
      value = operator === "+" ? value + right : value - right;
    }
    return value;
  };
  try {
    const value = sum();
    return index === tokens.length ? value : undefined;
  } catch {
    return undefined;
  }
}

export function readApi(xml: string): LibvirtApi {
  const rawEnums: { name: string; type: string; value: string }[] = [];
  const constants = new Map<string, number>();
  const functions = new Map<string, { name: string; version: string }>();
  const enumVersions = new Map<string, string>();
  for (const match of xml.matchAll(ELEMENT)) {
    const attributes = attributesOf(match[2]!);
    const name = attributes.get("name");
    if (!name) continue;
    if (match[1] === "enum") {
      const type = attributes.get("type");
      const value = attributes.get("value");
      if (!type || value === undefined) {
        throw new Error(`libvirt-api.xml: enum ${name} has no type or value`);
      }
      rawEnums.push({ name, type, value });
      const version = attributes.get("version");
      if (version) enumVersions.set(name, version);
    } else if (match[1] === "function") {
      const version = attributes.get("version");
      if (version) functions.set(name.toLowerCase(), { name, version });
    } else {
      const raw = attributes.get("raw");
      const value = raw === undefined ? undefined : evaluateMacro(raw);
      if (value !== undefined) constants.set(name, value);
    }
  }

  const rawByName = new Map(rawEnums.map((entry) => [entry.name, entry.value]));
  const resolve = (name: string, seen: Set<string>): number => {
    const known = constants.get(name);
    if (known !== undefined) return known;
    const raw = rawByName.get(name);
    if (raw === undefined || seen.has(name)) {
      throw new Error(`libvirt-api.xml: cannot resolve enum value ${name}`);
    }
    seen.add(name);
    const value = /^-?(?:0x[0-9a-f]+|[0-9]+)$/i.test(raw)
      ? Number(raw)
      : resolve(raw, seen);
    constants.set(name, value);
    return value;
  };
  const enums = rawEnums.map((entry) => ({
    name: entry.name,
    type: entry.type,
    value: resolve(entry.name, new Set()),
  }));
  return { enums, constants, enumVersions, functions };
}
