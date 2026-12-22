export type Json = Record<string, unknown>;
export type Change = [path: string, value: unknown];

/** The body with one value replaced, or taken out when it is undefined. */
export const changed = (body: Json, [path, value]: Change): Json => {
  const copy = structuredClone(body);
  const keys = path.split(".");
  const last = keys.pop() as string;
  const holder = keys.reduce((part, key) => part[key] as Json, copy);
  if (value === undefined) delete holder[last];
  else holder[last] = value;
  return copy;
};

/** The paths of the changes after which the schema still accepts the body. */
export const accepted = (
  schema: { safeParse(value: unknown): { success: boolean } },
  body: Json,
  changes: Change[],
) =>
  changes
    .filter((change) => schema.safeParse(changed(body, change)).success)
    .map(([path]) => path);
