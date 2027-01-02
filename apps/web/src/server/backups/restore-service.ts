import { isBackupFileName } from '@rebroid/core/contracts/backup-files'
import { backupPassphraseField, requestRestoreSchema } from '@rebroid/core/contracts/backups'
import 'server-only'
import { z } from 'zod'
import { auditActorLabel } from '@/server/audit/actor-label'
import { countConfirmationAttempt } from '@/server/auth/account-confirmation'
import { getCurrentUser, requireAdmin } from '@/server/auth/authorization'
import { userService } from '@/server/auth/user'
import { PublicActionError } from '@/server/errors/public-action-error'
import { orchestratorBackupsClient } from '@/server/orchestrator/backups/client'
import {
  restoreConfirmationText,
  type ConsoleRestoreStatus,
  type RequestRestoreInput,
  type RestoreEntryPoint,
  type StartRestorePreflightInput
} from '@/shared/contracts/backups'
import { recordRestoreRequestedAudit, type BackupActor } from './backup-audit'
import { findSetupAdministrator } from './setup-administrator'

export const startRestorePreflightInput = z.strictObject({
  fileName: z.string().refine(isBackupFileName),
  passphrase: backupPassphraseField
}) satisfies z.ZodType<StartRestorePreflightInput>

export const requestRestoreInput = z.strictObject({
  ...requestRestoreSchema.pick({ preflightId: true, keepCurrentDeviceData: true }).shape,
  password: z.string().max(1024),
  confirmation: z.string().max(100)
}) satisfies z.ZodType<RequestRestoreInput>

export const restorePreflightIdInput = z.uuid()

const setupForbidden = () =>
  new PublicActionError('Only the initial administrator can restore a backup during setup.', {
    code: 'forbidden',
    status: 403
  })

/**
 * The account allowed to restore from an entry point: a platform administrator on the console, or on the
 * setup screen the initial administrator while the instance is still empty.
 */
const restoreActor = async (entryPoint: RestoreEntryPoint): Promise<BackupActor> => {
  if (entryPoint === 'console') return requireAdmin('api')
  const actor = await findSetupAdministrator()
  if (!actor) throw setupForbidden()
  if (!(await orchestratorBackupsClient.setupEligibility()).empty)
    throw new PublicActionError(
      'This instance already has devices, workflows or virtual machine settings, so a backup cannot be restored from setup. Sign in and restore from Administration → System → Backups.',
      { code: 'conflict', status: 409 }
    )
  return actor
}

export const startRestorePreflight = async (entryPoint: RestoreEntryPoint, input: StartRestorePreflightInput) => {
  const actor = await restoreActor(entryPoint)
  return orchestratorBackupsClient.startRestorePreflight({
    fileName: input.fileName,
    ...(input.passphrase ? { passphrase: input.passphrase } : {}),
    requestedBy: { userId: actor.id, label: auditActorLabel(actor) }
  })
}

export const getRestorePreflight = async (entryPoint: RestoreEntryPoint, id: string) => {
  await restoreActor(entryPoint)
  return orchestratorBackupsClient.getRestorePreflight(id)
}

/**
 * Starts a restore from a passed check. The session is re-verified with the account password and the typed
 * confirmation, and the request is audited in the current database before the orchestrator stops devices
 * and restarts, so the event survives in the pre-restore folder.
 */
export const requestRestore = async (entryPoint: RestoreEntryPoint, input: RequestRestoreInput) => {
  const actor = await restoreActor(entryPoint)
  if (input.confirmation !== restoreConfirmationText)
    throw new PublicActionError(`Enter ${restoreConfirmationText} to confirm.`, { code: 'validation', status: 422 })
  // Never cleared here: a right password that starts no restore must not allow more guesses elsewhere.
  countConfirmationAttempt(actor, 'backup.restore.requested')
  if (!(await userService.verifyUserPassword(actor.id, input.password)))
    throw new PublicActionError('Password is incorrect.', { code: 'validation', status: 422 })
  const preflight = await orchestratorBackupsClient.getRestorePreflight(input.preflightId)
  const details = {
    entryPoint,
    keepCurrentDeviceData: input.keepCurrentDeviceData,
    preflightId: input.preflightId
  }
  recordRestoreRequestedAudit(actor, preflight.fileName, details)
  try {
    return await orchestratorBackupsClient.requestRestore({
      preflightId: input.preflightId,
      keepCurrentDeviceData: input.keepCurrentDeviceData,
      entryPoint,
      requestedBy: { userId: actor.id, label: auditActorLabel(actor) }
    })
  } catch (error) {
    recordRestoreRequestedAudit(actor, preflight.fileName, details, 'failure')
    throw error
  }
}

/** Whether a restore is running, for every signed-in console. Only administrators see what blocked one. */
export const loadConsoleRestoreStatus = async (): Promise<ConsoleRestoreStatus> => {
  const user = await getCurrentUser('api')
  const status = await orchestratorBackupsClient.restoreStatus()
  return user.isPlatformAdmin ? status : { state: status.state }
}

/** The same status for the setup screen, whose administrator has not finished the password change yet. */
export const loadSetupRestoreStatus = async (): Promise<ConsoleRestoreStatus> => {
  if (!(await findSetupAdministrator()))
    throw new PublicActionError('Sign in to continue.', { code: 'unauthenticated', status: 401 })
  return orchestratorBackupsClient.restoreStatus()
}

export const dismissRestoreResult = async () => {
  await requireAdmin('api')
  return orchestratorBackupsClient.dismissRestoreResult()
}

/** The backup step opens rather than wait longer than this on the orchestrator. */
const setupRestoreOfferTimeoutMs = 2_000

/**
 * Whether the first setup has a backup step: web holds only its administrator and the orchestrator is
 * empty. Only decides what the screen shows; every restore action checks eligibility again without a short deadline.
 */
export const setupRestoreOffered = async () => {
  if (!(await findSetupAdministrator())) return false
  try {
    return (await orchestratorBackupsClient.setupEligibility({ timeoutMs: setupRestoreOfferTimeoutMs })).empty
  } catch {
    // The restore asks again before it starts, so a slow first start does not hide it.
    return true
  }
}
