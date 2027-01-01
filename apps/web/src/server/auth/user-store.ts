import { PublicActionError } from '@/server/errors/public-action-error'
import { isAssistant } from '@/server/orchestrator/automations/assistant-rules'
import {
  readUsersFileFromDatabase,
  UsersDirectoryConflictError,
  writeUsersFileToDatabase
} from '@/server/persistence/users-repository'
import { assertAssistantDirectoryChange, assertSameAdministrators } from '@/server/users/assistant-directory-guard'
import { createViewerRevocationJob, finishViewerRevocation } from '@/server/users/viewer-revocation-job'
import { getWebSettings } from '@/server/web-settings/store'
import { defaultAccentColor } from '@/shared/model/theme/accent-color'
import { administratorsGroupId } from '@/shared/permissions/effective-access'
import { reauthorizeApiToken } from './api-tokens'
import { hashPassword } from './password-hashing'
import { assertAdministratorForMutation, assertAdministratorOfWorkflow } from './user-admin-guard'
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
    locale: (await getWebSettings()).defaultLocale,
    localeSource: 'default',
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

type DirectoryScope = 'groups:write' | 'users:write'

export type DirectoryMutation =
  | AdministratorMutation
  | {
      apiToken: { ownerUserId: string; tokenId: string; scope: DirectoryScope }
      requestId: string
    }
  | {
      /** A step of a workflow, for its owner. With the token that started the run, both have to have the right. */
      workflow: { ownerUserId: string; tokenId?: string; scope: DirectoryScope; assistant?: true }
      requestId: string
    }

/** Who changes the directory without a session of their own, as the accounts are at this turn of the queue. */
const assertInitiator = (file: UsersFile, actor: DirectoryMutation) => {
  if ('identity' in actor) return assertAdministratorForMutation(file, actor.identity)
  const { ownerUserId, tokenId, scope } = 'workflow' in actor ? actor.workflow : actor.apiToken
  if ('workflow' in actor) assertAdministratorOfWorkflow(file, ownerUserId)
  if (tokenId !== undefined) reauthorizeApiToken(ownerUserId, tokenId, scope)
}

/** What nobody but a signed-in administrator does, whatever the change was made with. */
const assertWithinInitiator = (actor: DirectoryMutation, before: UsersFile, after: UsersFile) => {
  if ('identity' in actor) return
  const isOfWorkflow = 'workflow' in actor
  const { ownerUserId, tokenId, scope } = isOfWorkflow ? actor.workflow : actor.apiToken
  const scopes = tokenId === undefined ? undefined : reauthorizeApiToken(ownerUserId, tokenId, scope).scopes
  if (isAssistant({ scopes, assistant: isOfWorkflow ? actor.workflow.assistant : undefined }))
    assertAssistantDirectoryChange(ownerUserId, before, after)
  if (isOfWorkflow) assertSameAdministrators('Workflows', before, after)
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
    throw new PublicActionError('Accounts changed at the same time. Try again.', {
      messageKey: 'errors.accounts.concurrentChange',
      code: 'conflict',
      status: 409
    })
  })
}

export const mutateUsersFile = async <Result>(
  mutation: (file: UsersFile) => Promise<Result> | Result,
  revokeViewerFor?: string | readonly string[]
) => {
  const revokedOwners = typeof revokeViewerFor === 'string' ? [revokeViewerFor] : (revokeViewerFor ?? [])
  const revocation = revokedOwners.length ? createViewerRevocationJob(revokedOwners) : undefined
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
  /** Accounts removed by the mutation. Their owned resources outside the web app are cleared too. */
  deletedOwners?: readonly string[]
}

export const mutateAdministratorUsersFile = async <Value>(
  actor: DirectoryMutation,
  mutation: (
    file: UsersFile,
    requireAdminManagement: () => void
  ) => AdministratorMutationResult<Value> | Promise<AdministratorMutationResult<Value>>
) => {
  const committed = await enqueueUsersMutation(async (file, base) => {
    assertInitiator(file, actor)
    const requireAdminManagement = () => {
      if ('apiToken' in actor) {
        reauthorizeApiToken(actor.apiToken.ownerUserId, actor.apiToken.tokenId, 'users:manage-admins')
      }
    }
    const { value, affectedOwners, deletedOwners } = await mutation(file, requireAdminManagement)
    // The pending revocation commits in the same transaction as the access change. Viewer grants and viewer
    // authorization refuse an owner with a pending revocation, so the orchestrator call can run after the queue.
    const revocation: ViewerRevocationJob | undefined = affectedOwners?.length
      ? createViewerRevocationJob([...new Set(affectedOwners)], actor.requestId, [...new Set(deletedOwners)])
      : undefined
    // Hashing passwords can yield while a token is revoked.
    assertWithinInitiator(actor, base, file)
    writeUsersFileToDatabase(file, revocation, base)
    return { value, revocation }
  })
  // The queue is released before the orchestrator call. A failed call leaves the job for web maintenance to retry.
  const complete = !committed.revocation || (await finishViewerRevocation(committed.revocation))
  return { value: committed.value, viewerRevocation: complete ? ('complete' as const) : ('pending' as const) }
}

export type BulkItemResult<Value> =
  { id: string; ok: true; value: Value } | { id: string; ok: false; error: PublicActionError }

/**
 * Applies one change per id inside a single directory mutation, so N accounts take one queue entry and one write.
 * `apply` must refuse an item with a PublicActionError before it changes the file; the other items still commit.
 */
export const settleEachInDirectory = async <Value>(
  ids: readonly string[],
  apply: (id: string) => AdministratorMutationResult<Value> | Promise<AdministratorMutationResult<Value>>
): Promise<AdministratorMutationResult<BulkItemResult<Value>[]>> => {
  const results: BulkItemResult<Value>[] = []
  const affectedOwners = new Set<string>()
  const deletedOwners = new Set<string>()
  for (const id of ids) {
    try {
      const { value, affectedOwners: owners = [], deletedOwners: deleted = [] } = await apply(id)
      owners.forEach(owner => affectedOwners.add(owner))
      deleted.forEach(owner => deletedOwners.add(owner))
      results.push({ id, ok: true, value })
    } catch (error) {
      if (!(error instanceof PublicActionError)) throw error
      results.push({ id, ok: false, error })
    }
  }
  return { value: results, affectedOwners: [...affectedOwners], deletedOwners: [...deletedOwners] }
}
