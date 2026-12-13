import 'server-only'
import { recordAuditEvent } from '@/server/audit/events'
import { appendAuditEvent } from '@/server/persistence/audit-repository'

export interface BackupActor {
  id: string
  name?: string | null
  username?: string | null
}

export const backupActorLabel = (actor: BackupActor) => actor.name || actor.username || actor.id

export type BackupAuditAction = 'created' | 'cancelled' | 'deleted' | 'downloaded' | 'uploaded'

/** Records who handled backup data. Never pass the passphrase in `details`. */
export const recordBackupAudit = (
  actor: BackupActor,
  action: BackupAuditAction,
  resource: { type: 'backup_job' | 'backup_file'; id: string } | null,
  details?: Record<string, unknown>
) =>
  recordAuditEvent({
    actorUserId: actor.id,
    actorLabel: backupActorLabel(actor),
    category: 'backup',
    action: `backup.${action}`,
    resourceType: resource?.type ?? 'backup_file',
    resourceId: resource?.id ?? null,
    resourceLabel: resource?.type === 'backup_file' ? resource.id : null,
    outcome: 'success',
    details
  })

/**
 * Records a restore request synchronously, before the orchestrator is asked to restart. The event must be in
 * the current database when its files are moved to the pre-restore folder, so it cannot wait for the response.
 * When the orchestrator then refuses, the same request is recorded again as a failure.
 */
export const recordRestoreRequestedAudit = (
  actor: BackupActor,
  fileName: string,
  details: { entryPoint: 'console' | 'setup'; keepCurrentDeviceData: boolean; preflightId: string },
  outcome: 'success' | 'failure' = 'success'
) =>
  appendAuditEvent({
    actorUserId: actor.id,
    actorLabel: backupActorLabel(actor),
    category: 'backup',
    action: 'backup.restore.requested',
    resourceType: 'backup_file',
    resourceId: fileName,
    resourceLabel: fileName,
    outcome,
    details
  })
