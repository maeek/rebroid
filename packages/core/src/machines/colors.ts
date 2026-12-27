/**
 * The colours a person can choose for the icon of a machine or a container
 * template, in the order a picker lists them. The orchestrator stores and
 * validates the key, and the web app says what it looks like. No key means
 * automatic: the colour of the first letter of the name.
 */
export const machineColorKeys = [
  "red",
  "orange",
  "amber",
  "lime",
  "green",
  "teal",
  "cyan",
  "blue",
  "indigo",
  "violet",
  "pink",
  "slate",
] as const;

export type MachineColorKey = (typeof machineColorKeys)[number];

export const isMachineColorKey = (value: unknown): value is MachineColorKey =>
  typeof value === "string" &&
  (machineColorKeys as readonly string[]).includes(value);

/** The colour a stored value means. One that a later release dropped is automatic again. */
export const machineColorOf = (stored: unknown): MachineColorKey | null =>
  isMachineColorKey(stored) ? stored : null;
