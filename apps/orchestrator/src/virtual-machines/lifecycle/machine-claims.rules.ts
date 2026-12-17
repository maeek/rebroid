import type { MachineState } from '../../libvirt/contracts/libvirt-machine';

/** What an observed state means for a machine's claim. */
export type ClaimDecision = 'claim' | 'release' | 'keep';

/**
 * A machine is open unless it is shut off: paused, shutting down, crashed and
 * suspended machines still hold their memory. A state this version does not
 * know changes nothing.
 */
export const claimDecisionFor = (state: MachineState): ClaimDecision => {
  if (state === 'shutoff') return 'release';
  if (state === 'unknown') return 'keep';
  return 'claim';
};

export interface ObservedMachine {
  uuid: string;
  state: MachineState;
}

/** What a full snapshot of a host changes in its claims. Machines in `held` are never released. */
export const claimChanges = (
  claimed: ReadonlySet<string>,
  snapshot: readonly ObservedMachine[],
  held: ReadonlySet<string>,
): { add: string[]; remove: string[] } => {
  const add: string[] = [];
  const remove: string[] = [];
  const present = new Set<string>();
  for (const machine of snapshot) {
    present.add(machine.uuid);
    const decision = claimDecisionFor(machine.state);
    if (decision === 'claim' && !claimed.has(machine.uuid)) {
      add.push(machine.uuid);
    }
    if (
      decision === 'release' &&
      claimed.has(machine.uuid) &&
      !held.has(machine.uuid)
    ) {
      remove.push(machine.uuid);
    }
  }
  for (const uuid of claimed) {
    if (!present.has(uuid) && !held.has(uuid)) remove.push(uuid);
  }
  return { add, remove };
};
