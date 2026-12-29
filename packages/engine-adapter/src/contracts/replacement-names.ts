/**
 * While a container is replaced, the new one is `<name>-update-<mark>` until it
 * takes the name, and the old one is `<name>-before-<mark>` from then on.
 */
export const replacementNames = (name: string, mark: string) => {
  const start = name.slice(0, 100);
  return { created: `${start}-update-${mark}`, old: `${start}-before-${mark}` };
};

const leftoverName = /^(.+)-(?:before|update)-[0-9a-f]{8}$/;

/**
 * Names of the containers that a replacement left when it could not end. One of
 * them may be the only one with the service or its data, so a clean-up keeps them.
 */
export const unfinishedReplacements = (
  names: readonly string[],
): ReadonlySet<string> => {
  const left = new Set<string>();
  for (const name of names) {
    const start = leftoverName.exec(name)?.[1];
    if (start === undefined) continue;
    left.add(name);
    for (const other of names)
      if (other.slice(0, 100) === start) left.add(other);
  }
  return left;
};
