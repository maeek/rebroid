import type { z } from 'zod';

type Same<Left, Right> =
  (<T>() => T extends Left ? 1 : 2) extends <T>() => T extends Right ? 1 : 2
    ? true
    : false;

/**
 * Declares the schema of the contract type `T`. It compiles only when the
 * schema's output is that type exactly: a field or a value of an enum that is
 * missing on one side is an error here, not a failed call on a user's host.
 */
export const schemaOf =
  <T>() =>
  <Schema extends z.ZodType>(
    schema: Schema &
      (Same<T, z.output<Schema>> extends true
        ? unknown
        : { differs: z.output<Schema> }),
  ): z.ZodType<T> =>
    schema as unknown as z.ZodType<T>;

/** Optional properties `keys`, each with `value`. */
export const optionalProperties = <Key extends string, Value extends z.ZodType>(
  keys: readonly Key[],
  value: Value,
): Record<Key, z.ZodOptional<Value>> =>
  Object.fromEntries(
    keys.map((key) => [key, value.optional()]),
  ) as unknown as Record<Key, z.ZodOptional<Value>>;
