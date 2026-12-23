import type { z } from 'zod';

/** Optional properties `keys`, each with `value`. */
export const optionalProperties = <Key extends string, Value extends z.ZodType>(
  keys: readonly Key[],
  value: Value,
): Record<Key, z.ZodOptional<Value>> =>
  Object.fromEntries(
    keys.map((key) => [key, value.optional()]),
  ) as unknown as Record<Key, z.ZodOptional<Value>>;
