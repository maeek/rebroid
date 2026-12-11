/**
 * Joins a caller to the operation already pending for `key`, or starts one.
 * The entry is removed when the operation that created it settles.
 */
export function coalesceByKey<T>(
  pendingOperations: Map<string, Promise<unknown>>,
  key: string,
  operation: () => Promise<T>,
): Promise<T> {
  const existing = pendingOperations.get(key);
  if (existing) {
    return existing as Promise<T>;
  }

  const pending = operation().finally(() => {
    if (pendingOperations.get(key) === pending) {
      pendingOperations.delete(key);
    }
  });
  pendingOperations.set(key, pending);
  return pending;
}
