import type { ManagedOwner } from './resource-labels';

/**
 * A list the modules whose machines run in managed containers add themselves to
 * when they are constructed.
 */
export const MANAGED_RUNTIMES = Symbol('MANAGED_RUNTIMES');

export interface ManagedRuntimeOwner {
  /** The kind on the labels of its resources. */
  kind: string;
  /** Which of these machines still exist. */
  findExistingIds(ids: string[]): Promise<ReadonlySet<string>>;
  /**
   * The digests or ids of images its machines start from, also while none of
   * them runs. An image pulled by its digest has no tag, so the engine calls it
   * dangling as soon as no container uses it.
   */
  imagesInUse?(): Promise<ReadonlySet<string>>;
}

/**
 * Asks each owner once and returns a test for machines that no longer exist.
 * A machine whose kind has no owner is never reported, because nobody can tell.
 */
export async function findOrphans(
  owners: readonly ManagedRuntimeOwner[],
  machines: readonly ManagedOwner[],
) {
  const missing = new Map<string, ReadonlySet<string>>();
  await Promise.all(
    owners.map(async (owner) => {
      const ids = machines
        .filter(({ kind }) => kind === owner.kind)
        .map(({ id }) => id);
      if (ids.length === 0) return;
      const existing = await owner.findExistingIds([...new Set(ids)]);
      missing.set(owner.kind, new Set(ids.filter((id) => !existing.has(id))));
    }),
  );
  return ({ kind, id }: ManagedOwner) => missing.get(kind)?.has(id) ?? false;
}
