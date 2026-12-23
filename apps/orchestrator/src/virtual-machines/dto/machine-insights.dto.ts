import type { MachinePendingChanges as MachinePendingChangesAnswer } from '@rebroid/core/virtual-machines/stats';
import type { MachinePendingChanges } from '@rebroid/libvirt-adapter/contracts';

export const machinePendingChangesDto = (
  value: MachinePendingChanges,
): MachinePendingChangesAnswer => ({
  running: value.running,
  xml: value.xml,
  changes: value.changes.map((change) =>
    change.scope === 'device'
      ? { ...change, area: null }
      : { ...change, kind: null, summary: null },
  ),
});
