import 'server-only'
import { z } from 'zod'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { getCurrentUser } from '@/server/auth/authorization'
import { requireFeature } from '@/server/orchestrator/features'
import { volumeUploadFormat } from '@/shared/model/virtual-machines/volume-upload-input'

/**
 * Who may upload a volume image the orchestrator asked about, for the browser session whose cookies it forwarded:
 * a platform administrator while the virtual machines feature is on. Returns null to deny.
 */
export const authorizeVolumeUpload = async () => {
  try {
    const user = await getCurrentUser('api')
    await requireFeature('feature.virtual-machines', 'api')
    if (!user.id || !user.isPlatformAdmin) return null
    return { userId: user.id, label: auditActorLabel(user) }
  } catch {
    return null
  }
}

const reportedUpload = z.strictObject({
  userId: z.string().min(1).max(200),
  label: z.string().max(320),
  hostId: z.string().min(1).max(200),
  poolUuid: z.uuid(),
  name: z.string().refine(name => volumeUploadFormat(name) !== null),
  sizeBytes: z.number().int().min(1),
  outcome: z.enum(['success', 'failure'])
})

export const parseReportedVolumeUpload = (body: unknown) => {
  const parsed = reportedUpload.safeParse(body)
  return parsed.success ? parsed.data : null
}

/** Audits how an upload ended, for the account this module authorized when it began. */
export const recordVolumeUpload = (upload: z.infer<typeof reportedUpload>) =>
  recordAuditEvent({
    actorUserId: upload.userId,
    actorLabel: upload.label,
    category: 'virtual_machine',
    action: 'virtual_machine.volume.uploaded',
    resourceType: 'storage_volume',
    resourceId: `${upload.hostId}/${upload.poolUuid}/${upload.name}`,
    resourceLabel: upload.name,
    outcome: upload.outcome,
    details: { hostId: upload.hostId, poolUuid: upload.poolUuid, sizeBytes: upload.sizeBytes }
  })
