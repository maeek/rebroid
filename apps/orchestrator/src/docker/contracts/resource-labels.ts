import {
  resourceLabels,
  type ManagedOwner,
} from '@rebroid/engine-adapter/contracts';

export { resourceLabels, type ManagedOwner };

export const androidKind = 'android';
/** Rebroid's own services, such as the display sidecar. */
export const platformKind = 'platform';

type Labels = Readonly<Record<string, string>> | null | undefined;

/** Who a resource belongs to, or null when Rebroid does not manage it for anyone. */
export function managedOwnerOf(labels: Labels): ManagedOwner | null {
  const id = labels?.[resourceLabels.reference];
  if (!id || labels[resourceLabels.managed] !== 'true') return null;
  const unlabelledKind = id === platformKind ? platformKind : androidKind;
  return { kind: labels[resourceLabels.kind]?.trim() || unlabelledKind, id };
}

export function belongsTo(labels: Labels, owner: ManagedOwner) {
  const actual = managedOwnerOf(labels);
  return actual?.kind === owner.kind && actual.id === owner.id;
}

export function isRuntimeOf(labels: Labels, owner: ManagedOwner) {
  return (
    belongsTo(labels, owner) && labels?.[resourceLabels.component] === 'runtime'
  );
}
