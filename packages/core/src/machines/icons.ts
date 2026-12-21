/**
 * The icons a machine record can carry, in the order a picker lists them.
 * The orchestrator stores and validates the key, and the web app draws the
 * glyph. No key means the generic desktop icon.
 */
export const machineIconKeys = [
  "linux",
  "ubuntu",
  "debian",
  "fedora",
  "redhat",
  "arch",
  "opensuse",
  "windows",
  "freebsd",
  "android",
  "server",
  "desktop",
  "terminal",
] as const;

export type MachineIconKey = (typeof machineIconKeys)[number];

export const isMachineIconKey = (value: unknown): value is MachineIconKey =>
  typeof value === "string" &&
  (machineIconKeys as readonly string[]).includes(value);
