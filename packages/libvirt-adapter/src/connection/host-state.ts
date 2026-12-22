import type { HostState } from '../contracts/libvirt-host';

/** Whether two states tell the same, however long each has lasted. */
export const sameState = (left: HostState, right: HostState) =>
  left.state === right.state &&
  (left.state === 'disabled' ||
    (right.state !== 'disabled' &&
      left.state !== 'connected' &&
      right.state !== 'connected' &&
      left.reason?.code === right.reason?.code));
