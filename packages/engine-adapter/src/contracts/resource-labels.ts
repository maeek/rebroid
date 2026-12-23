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
