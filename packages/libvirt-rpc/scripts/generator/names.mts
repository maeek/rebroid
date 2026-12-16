// Naming rules for the generated TypeScript.

export const camel = (snake: string): string =>
  snake
    .toLowerCase()
    .replace(/_([a-z0-9])/g, (_, character: string) => character.toUpperCase());

export const pascal = (snake: string): string => {
  const value = camel(snake);
  return value[0]!.toUpperCase() + value.slice(1);
};

/** libvirt field names, camel-cased only where they contain underscores. */
export const fieldName = (name: string): string =>
  name.includes("_") ? camel(name) : name;

/** Keys of a constant group: members without their shared prefix. */
export function stripSharedPrefix(names: string[]): string[] {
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

/** `remote_domain_get_xml_desc_args` to `DomainGetXmlDescArgs`, `virNetMessageHeader` to `NetMessageHeader`. */
export function typeNameOf(name: string, prefix: string | null): string {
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
export const constantGroupName = (type: string): string =>
  /^vir[A-Z]/.test(type) ? type.slice(3) : pascal(type);
