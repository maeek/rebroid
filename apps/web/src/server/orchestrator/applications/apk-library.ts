import 'server-only'
import { z } from 'zod'
import { recordAuditEvent } from '@/server/audit/events'
import { PublicActionError } from '@/server/errors/public-action-error'
import { hasPermission } from '@/shared/permissions/permissions'
import { getCurrentUserContext } from '../current-user'
import { orchestratorApkUploadsClient } from './apk-client'
import type { ApkChoice } from '@/shared/contracts/apk-library'
import type { UploadedApk } from '@/shared/contracts/application'
import type { PermissionId } from '@/shared/permissions/permissions'

const mutation = z.object({
  action: z.enum(['block', 'unblock', 'delete']),
  ids: z.array(z.string().max(300)).min(1).max(100),
  scope: z.enum(['sha256', 'package']).optional(),
  reason: z.string().trim().max(500).optional()
})

const forbidden = () =>
  new PublicActionError('You do not have access to this APK operation.', {
    code: 'forbidden',
    status: 403
  })

export const loadApkLibrary = async () => {
  const { permissions } = await getCurrentUserContext()
  if (!hasPermission(permissions, 'apks:review')) throw forbidden()
  return {
    entries: await orchestratorApkUploadsClient.listLibrary(),
    canDelete: hasPermission(permissions, 'apks:delete'),
    canBlock: hasPermission(permissions, 'apks:block')
  }
}

export const mutateApkLibrary = async (readInput: () => Promise<unknown>) => {
  const { ownerUserId, permissions } = await getCurrentUserContext('api')
  if (!hasPermission(permissions, 'apks:review')) throw forbidden()
  const parsed = mutation.safeParse(await readInput())
  if (!parsed.success) {
    throw new PublicActionError('Choose up to 100 APKs and a valid action.', { code: 'validation', status: 400 })
  }
  const data = parsed.data
  const permission = data.action === 'delete' ? 'apks:delete' : 'apks:block'
  if (!hasPermission(permissions, permission)) throw forbidden()
  if (data.action !== 'delete' && (!data.scope || (data.action === 'block' && !data.reason))) {
    throw new PublicActionError('Choose a block scope and enter a reason when blocking.', {
      code: 'validation',
      status: 400
    })
  }
  const result = await orchestratorApkUploadsClient.mutateLibrary(data)
  recordAuditEvent({
    actorUserId: ownerUserId,
    actorLabel: ownerUserId,
    category: 'apk',
    action: `apk.${data.action}`,
    resourceType: 'apk',
    details: { ids: data.ids, scope: data.scope, reason: data.reason, ...result }
  })
  return result
}

const readApkChooser = async () => {
  const user = await getCurrentUserContext()
  const allowed: PermissionId[] = ['applications:create', 'applications:update-apk']
  if (!allowed.some(permission => hasPermission(user.permissions, permission))) throw forbidden()
  return user
}

export function readSelectableApks(selectedId: string): Promise<UploadedApk>
export function readSelectableApks(selectedId: string | null): Promise<UploadedApk | ApkChoice[]>
export async function readSelectableApks(selectedId: string | null) {
  const user = await readApkChooser()
  if (selectedId !== null) {
    if (!z.uuid().safeParse(selectedId).success) {
      throw new PublicActionError('Choose a valid APK.', { code: 'validation', status: 400 })
    }
    const upload = await orchestratorApkUploadsClient.findUploadedApk(selectedId, user.ownerUserId)
    if (!upload) {
      throw new PublicActionError('This APK is unavailable. Choose another file.', { code: 'conflict', status: 409 })
    }
    return upload
  }
  return orchestratorApkUploadsClient.listChoices(user.ownerUserId)
}

const sha256Schema = z.string().regex(/^[a-fA-F0-9]{64}$/)

/**
 * Selects the APK with this hash among the user's own and shared choices, as `readSelectableApks(id)` would,
 * or null when there is none. One browser request instead of a list download and a second selection read.
 */
export const findSelectableApkBySha256 = async (sha256: string): Promise<UploadedApk | null> => {
  const user = await readApkChooser()
  if (!sha256Schema.safeParse(sha256).success) {
    throw new PublicActionError('Enter a valid SHA-256 hash.', { code: 'validation', status: 400 })
  }
  const wanted = sha256.toLowerCase()
  const choices = await orchestratorApkUploadsClient.listChoices(user.ownerUserId)
  const match = choices.find(choice => choice.sha256.toLowerCase() === wanted)
  return match ? orchestratorApkUploadsClient.findUploadedApk(match.id, user.ownerUserId) : null
}
