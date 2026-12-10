import { PublicActionError } from '@/server/errors/public-action-error'
import {
  readUsersFileFromDatabase,
  UsersDirectoryConflictError,
  writeUsersFileToDatabase
} from '@/server/persistence/users-repository'
import { revokeViewerSessionsForUsers } from '@/server/users/revoke-viewer-sessions'
import { createViewerRevocationJob, finishViewerRevocation } from '@/server/users/viewer-revocation-job'
import { defaultAccentColor } from '@/shared/model/theme/accent-color'
import { administratorsGroupId } from '@/shared/permissions/effective-access'
import { reauthorizeApiToken } from './api-tokens'
import { hashPassword } from './password-hashing'
import { assertAdministratorForMutation } from './user-admin-guard'
import { bootstrapAdminId, defaultGroups, nowIso } from './user-model'
import type { AccountSessionIdentity } from './session-identity'
import type { StoredUser, UsersFile } from './user-model'
import type { ViewerRevocationJob } from '@/server/persistence/web-maintenance-repository'

// Route handlers and Server Actions can load separate copies of this module, so the queue lives on globalThis.
const runtime = globalThis as typeof globalThis & { rebroidUsersMutationQueue?: Promise<void> }

const defaultAdminUser = async (): Promise<StoredUser> => {
  const initialPassword = process.env.INITIAL_ADMIN_PASSWORD
  if (!initialPassword) {
    throw new Error('INITIAL_ADMIN_PASSWORD is required when creating the first administrator.')
  }
  const now = nowIso()
  return {
    id: bootstrapAdminId,
    username: 'admin',
    name: 'Admin',
    groupIds: [administratorsGroupId],
    disabled: false,
    passwordChangeRequired: true,
    sessionVersion: 1,
    avatarDataUrl: null,
    accentColor: defaultAccentColor,
    passwordHash: await hashPassword(initialPassword),
    mfaSecretEncrypted: null,
    mfaRecoveryCodeHashes: [],
    createdAt: now,
    updatedAt: now
  }
}

export const readUsersFile = async (userId?: string): Promise<UsersFile> => {
  const stored = readUsersFileFromDatabase(userId)
  if (stored !== null) return stored

  const initial = { groups: defaultGroups(), users: [await defaultAdminUser()] }
  const initialized = readUsersFileFromDatabase(userId)
  if (initialized !== null) return initialized
  writeUsersFileToDatabase(initial)
  return initial
}

export type AdministratorMutation = {
  identity: AccountSessionIdentity
  requestId: string
}

export type DirectoryMutation =
  | AdministratorMutation
  | {
      apiToken: { ownerUserId: string; tokenId: string; scope: 'groups:write' | 'users:write' }
      requestId: string
    }

const enqueueUsersMutation = <Result>(mutation: (file: UsersFile, base: UsersFile) => Promise<Result>) => {
  const pending = (runtime.rebroidUsersMutationQueue ?? Promise.resolve()).then(async () => {
    const file = await readUsersFile()
    return mutation(file, structuredClone(file))
  })
  runtime.rebroidUsersMutationQueue = pending.then(
    () => undefined,
    () => undefined
  )
  return pending.catch((error: unknown) => {
    if (!(error instanceof UsersDirectoryConflictError)) throw error
    throw new PublicActionError('Accounts changed at the same time. Try again.', { code: 'conflict', status: 409 })
  })
}

export const mutateUsersFile = async <Result>(
  mutation: (file: UsersFile) => Promise<Result> | Result,
  revokeViewerFor?: string
) => {
  const revocation = revokeViewerFor ? createViewerRevocationJob([revokeViewerFor]) : undefined
  const result = await enqueueUsersMutation(async (file, base) => {
    const value = await mutation(file)
    writeUsersFileToDatabase(file, revocation, base)
    return value
  })
  if (revocation) await finishViewerRevocation(revocation)
  return result
}

type AdministratorMutationResult<Value> = {
  value: Value
  affectedOwners?: readonly string[]
}

export const mutateAdministratorUsersFile = async <Value>(
  actor: DirectoryMutation,
  mutation: (
    file: UsersFile,
    requireAdminManagement: () => void
  ) => AdministratorMutationResult<Value> | Promise<AdministratorMutationResult<Value>>
) => {
  const committed = await enqueueUsersMutation(async (file, base) => {
    const recheckApiActor = () => {
      if ('apiToken' in actor) {
        const { ownerUserId, tokenId, scope } = actor.apiToken
        reauthorizeApiToken(ownerUserId, tokenId, scope)
      }
    }
    if ('identity' in actor) assertAdministratorForMutation(file, actor.identity)
    else recheckApiActor()
    const requireAdminManagement = () => {
      if ('apiToken' in actor) {
        reauthorizeApiToken(actor.apiToken.ownerUserId, actor.apiToken.tokenId, 'users:manage-admins')
      }
    }
    const { value, affectedOwners } = await mutation(file, requireAdminManagement)
    let revocation: ViewerRevocationJob | undefined
    if (affectedOwners?.length) {
      const signal = AbortSignal.timeout(20_000)
      await Promise.all([
        revokeViewerSessionsForUsers(affectedOwners, signal),
        process.env.EXTERNAL_ADB_BROKER_SECRET
          ? revokeViewerSessionsForUsers(affectedOwners, signal, 'external')
          : undefined
      ])
      revocation = createViewerRevocationJob(affectedOwners, actor.requestId)
    }
    // Hashing passwords and revoking viewers can yield while a token is revoked.
    recheckApiActor()
    writeUsersFileToDatabase(file, revocation, base)
    return { value, revocation }
  })
  const complete = !committed.revocation || (await finishViewerRevocation(committed.revocation))
  return { value: committed.value, viewerRevocation: complete ? ('complete' as const) : ('pending' as const) }
}
