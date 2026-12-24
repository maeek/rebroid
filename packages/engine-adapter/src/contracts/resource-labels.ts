/** The labels Rebroid puts on the containers, networks and volumes it creates. */
export const resourceLabels = {
  managed: 'com.rebroid.managed',
  /** The machine's id, for every kind of machine. */
  reference: 'com.rebroid.application-id',
  component: 'com.rebroid.component',
  prefix: 'com.rebroid.resource-prefix',
  /**
   * The kind of machine. Resources created before this label lack it, and labels
   * cannot change after creation, so never filter an engine list by it.
   */
  kind: 'com.rebroid.kind',
  profile: 'com.rebroid.profile',
} as const;

/** The machine, or Rebroid service, a managed resource belongs to. */
export interface ManagedOwner {
  kind: string;
  id: string;
}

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
