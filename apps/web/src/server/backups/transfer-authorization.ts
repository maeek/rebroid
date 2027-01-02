import 'server-only'
import { z } from 'zod'
import { auditActorLabel } from '@/server/audit/actor-label'
import { getCurrentSessionIdentity, getCurrentUser } from '@/server/auth/authorization'
import { isBackupFileName } from '@/shared/contracts/backups'
import { recordBackupAudit, type BackupActor } from './backup-audit'
import { findSetupAdministrator } from './setup-administrator'

const transferRequest = z.discriminatedUnion('operation', [
  z.strictObject({
    operation: z.literal('download'),
    file: z.string().refine(isBackupFileName),
    /** 1 when the request asks for the file from its first byte. Any other one may resume a download. */
    first: z.enum(['0', '1']).default('1')
  }),
  z.strictObject({ operation: z.literal('upload') }),
  z.strictObject({ operation: z.literal('setup-upload') })
])

export type BackupTransferRequest = z.infer<typeof transferRequest>

export const parseBackupTransferRequest = (params: URLSearchParams) => {
  const parsed = transferRequest.safeParse(Object.fromEntries(params))
  return parsed.success ? parsed.data : null
}

type Actor = BackupActor & { isPlatformAdmin: boolean }

const platformAdministrator = async (): Promise<Actor | null> => {
  const user: Actor = await getCurrentUser('api')
  return user.isPlatformAdmin ? user : null
}

const resumeWindowMs = 24 * 60 * 60 * 1000
/** When each download that is in the audit log started, by sign-in and file. */
const startedDownloads = new Map<string, number>()

/** Whether a request goes on with a download that is in the audit log. A range of its own choice is no proof of one. */
const resumesDownload = (sessionId: string, { file, first }: { file: string; first: '0' | '1' }) => {
  const now = Date.now()
  for (const [key, startedAt] of startedDownloads) if (now - startedAt > resumeWindowMs) startedDownloads.delete(key)
  const key = `${sessionId}:${file}`
  if (first === '0' && startedDownloads.has(key)) return true
  startedDownloads.set(key, now)
  return false
}

/**
 * Who may make a backup transfer the orchestrator asked about, for the browser session whose cookies it
 * forwarded. Audits an allowed download once, whatever part of the file it asks for first; uploads are audited once
 * the orchestrator reports them stored. Returns null to deny.
 */
export const authorizeBackupTransfer = async (request: BackupTransferRequest) => {
  const actor = await (request.operation === 'setup-upload' ? findSetupAdministrator() : platformAdministrator()).catch(
    () => null
  )
  if (!actor) return null
  if (request.operation === 'download' && !resumesDownload((await getCurrentSessionIdentity()).sessionId, request))
    recordBackupAudit(actor, 'downloaded', { type: 'backup_file', id: request.file })
  return { userId: actor.id, label: auditActorLabel(actor) }
}

const storedUpload = z.strictObject({
  userId: z.string().min(1).max(200),
  label: z.string().max(320),
  fileName: z.string().refine(isBackupFileName),
  purpose: z.enum(['console', 'setup'])
})

export const parseStoredBackupUpload = (body: unknown) => {
  const parsed = storedUpload.safeParse(body)
  return parsed.success ? parsed.data : null
}

/** Audits an upload the orchestrator stored, for the account this module authorized when it began. */
export const recordStoredBackupUpload = (upload: z.infer<typeof storedUpload>) =>
  recordBackupAudit(
    { id: upload.userId, name: upload.label },
    'uploaded',
    { type: 'backup_file', id: upload.fileName },
    { purpose: upload.purpose }
  )
