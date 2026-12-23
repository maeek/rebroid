import type { HostReadStatus as HostReadStatusAnswer } from '@rebroid/core/virtual-machines/common';
import type { HostReadStatus } from '../inventory/inventory-read-types';

export const hostReadStatusDto = (
  host: HostReadStatus,
): HostReadStatusAnswer => ({
  hostId: host.hostId,
  name: host.name,
  kind: host.kind,
  state: host.state,
  available: host.available,
  stale: host.stale,
  refreshedAt: host.refreshedAt?.toISOString() ?? null,
});
