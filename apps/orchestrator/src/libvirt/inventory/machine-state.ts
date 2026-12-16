import { DomainState } from '@rebroid/libvirt-rpc';
import type {
  MachineState,
  MachineStateReason,
} from '../contracts/libvirt-machine';

const states: Readonly<Record<number, MachineState>> = {
  [DomainState.RUNNING]: 'running',
  [DomainState.BLOCKED]: 'blocked',
  [DomainState.PAUSED]: 'paused',
  [DomainState.SHUTDOWN]: 'shutting-down',
  [DomainState.SHUTOFF]: 'shutoff',
  [DomainState.CRASHED]: 'crashed',
  [DomainState.PMSUSPENDED]: 'suspended',
};

// Reason numbers are per state (virDomainRunningReason, virDomainPausedReason...).
const reasons: Readonly<
  Record<number, Readonly<Record<number, MachineStateReason>>>
> = {
  [DomainState.RUNNING]: {
    1: 'booted',
    2: 'migrated',
    3: 'restored',
    4: 'from-snapshot',
    5: 'unpaused',
    6: 'migration-canceled',
    7: 'save-canceled',
    8: 'wakeup',
    9: 'crashed',
    10: 'postcopy',
    11: 'postcopy-failed',
  },
  [DomainState.PAUSED]: {
    1: 'user',
    2: 'migration',
    3: 'save',
    4: 'dump',
    5: 'io-error',
    6: 'watchdog',
    7: 'from-snapshot',
    8: 'shutting-down',
    9: 'snapshot',
    10: 'crashed',
    11: 'starting-up',
    12: 'postcopy',
    13: 'postcopy-failed',
    14: 'api-error',
  },
  [DomainState.SHUTDOWN]: { 1: 'user' },
  [DomainState.SHUTOFF]: {
    1: 'shutdown',
    2: 'destroyed',
    3: 'crashed',
    4: 'migrated',
    5: 'save',
    6: 'failed',
    7: 'from-snapshot',
    8: 'daemon',
  },
  [DomainState.CRASHED]: { 1: 'panicked' },
};

/** Maps libvirt's state and reason numbers. Numbers this version does not know become `unknown`. */
export const machineStateOf = (
  state: number,
  reason: number,
): { state: MachineState; stateReason: MachineStateReason } => ({
  state: states[state] ?? 'unknown',
  stateReason: reasons[state]?.[reason] ?? 'unknown',
});
