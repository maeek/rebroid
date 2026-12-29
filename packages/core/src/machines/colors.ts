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

/**
 * The colours of hosts in the order they are given out, so that the first ones
 * look the least alike.
 */
export const hostColorOrder = [
  "blue",
  "orange",
  "violet",
  "teal",
  "pink",
  "amber",
  "cyan",
  "red",
  "lime",
  "indigo",
  "green",
  "slate",
] as const satisfies readonly MachineColorKey[];

/** The colour for a new host: the first one that the fewest hosts have. */
export const nextHostColor = (taken: readonly string[]): MachineColorKey => {
  const uses = (color: string) =>
    taken.filter((other) => other === color).length;
  return hostColorOrder.reduce<MachineColorKey>(
    (best, color) => (uses(color) < uses(best) ? color : best),
    hostColorOrder[0],
  );
};

/** The colour a stored value means. One that a later release dropped is automatic again. */
export const machineColorOf = (stored: unknown): MachineColorKey | null =>
  isMachineColorKey(stored) ? stored : null;
