/** A machine type of the host. `q35` is an alias whose `canonical` name is the current version. */
export interface HostMachineType {
  name: string;
  canonical: string | null;
}

/** The board a machine type emulates. Distributions add their own names, such as `pc-q35-noble`. */
const familyOf = (machine: string): string => {
  if (/q35/.test(machine)) return 'q35';
  if (/^(pc|ubuntu|pc-i440fx-.*)$/.test(machine)) return 'pc';
  return machine.replace(/-\d.*$/, '');
};

/**
 * The machine type to ask the host about: the wanted one when the host has it,
 * else its current one of the same family. Never one of another family, because
 * the guest would find other hardware.
 */
export const hostMachineType = (
  machineTypes: readonly HostMachineType[],
  wanted: string | null,
): { name: string | null; isListed: boolean } => {
  if (wanted === null) return { name: null, isListed: true };
  const isListed = machineTypes.some(
    ({ name, canonical }) => name === wanted || canonical === wanted,
  );
  if (isListed) return { name: wanted, isListed };
  const family = familyOf(wanted);
  const alias = machineTypes.find(
    ({ name, canonical }) => canonical !== null && familyOf(name) === family,
  );
  const current = alias?.canonical ?? null;
  return current
    ? { name: current, isListed: true }
    : { name: wanted, isListed: false };
};
