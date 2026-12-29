import type { Alert } from '@rebroid/core/contracts/alerts';
import type { AlertRow } from './persistence/alert.entities';

export const alertView = (row: AlertRow): Alert => ({
  id: row.id,
  kind: row.kind,
  hostId: row.hostId,
  hostName: row.hostName,
  target: row.target || null,
  targetId: row.targetId,
  reason: row.reason,
  value: row.value,
  limit: row.limitValue,
  minutes: row.minutes,
  startedAt: row.startedAt.toISOString(),
  endedAt: row.endedAt?.toISOString() ?? null,
});
