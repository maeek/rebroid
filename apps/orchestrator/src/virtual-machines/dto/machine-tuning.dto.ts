import type { UpdateMachineTuning } from '@rebroid/core/virtual-machines/tuning';
import type { MachineTuningChange } from '../tuning/machine-tuning.service';

/** The change as the service takes it. */
export const machineTuningChangeOf = ({
  interfaces,
  disks,
  ...change
}: UpdateMachineTuning): MachineTuningChange => ({
  ...change,
  interfaces: interfaces?.map(({ mac, ...bandwidth }) => ({
    mac: mac.toLowerCase(),
    ...bandwidth,
  })),
  disks: disks?.map(({ groupName, ...disk }) => ({
    ...disk,
    ...(groupName && { groupName }),
  })),
});
