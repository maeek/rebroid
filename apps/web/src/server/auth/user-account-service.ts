import { randomUUID } from 'node:crypto'
import 'server-only'
import { isSupportedLocale } from '@/i18n/locales'
import { PublicActionError } from '@/server/errors/public-action-error'
import { readAccountPolicy } from '@/server/persistence/account-policy-repository'
import { getWebSettings } from '@/server/web-settings/store'
import { defaultAccentColor, isAccentColor } from '@/shared/model/theme/accent-color'
import { administratorsGroupId } from '@/shared/permissions/effective-access'
import { hashPassword } from './password-hashing'
import { assertPasswordMeetsPolicy } from './password-policy'
import { assertCanChangeAdministrator } from './user-admin-guard'
import { nowIso, toPublicUser, validateAvatarDataUrl, validateGroupIds } from './user-model'
import {
  mutateAdministratorUsersFile,
  mutateUsersFile,
  settleEachInDirectory,
  type DirectoryMutation
} from './user-store'
import type { StoredUser, UsersFile } from './user-model'
import type { UserEditorInput } from '@/shared/contracts/auth-user'

const createUser = async (
  { username, password, groupIds, ...input }: UserEditorInput & { username: string; password: string },
  administrator: DirectoryMutation
) => {
  const { value } = await mutateAdministratorUsersFile(administrator, async (file, requireAdminManagement) => {
    const normalizedUsername = username.trim()
    if (!normalizedUsername) {
      throw new PublicActionError('Username is required.', {
        messageKey: 'errors.accounts.usernameRequired',
        code: 'validation',
        status: 422
      })
    }
    await assertPasswordMeetsPolicy(password)
    validateAvatarDataUrl(input.avatarDataUrl)
    if (input.accentColor !== undefined && !isAccentColor(input.accentColor)) {
      throw new PublicActionError('Unsupported accent color.', {
        messageKey: 'errors.accounts.unsupportedAccentColor',
        code: 'validation',
        status: 422
      })
    }
    assertSupportedLocale(input.locale)
    if (
      file.users.some(
        user => user.username.toLocaleLowerCase('en-US') === normalizedUsername.toLocaleLowerCase('en-US')
      )
    ) {
      throw new PublicActionError('Username already exists.', {
        messageKey: 'errors.accounts.usernameTaken',
        code: 'conflict',
        status: 409
      })
    }

    const policy = readAccountPolicy()
    // Without a choice, new accounts join the policy's default groups that still exist.
    const memberships = validateGroupIds(
      file.groups,
      groupIds ?? policy.defaultGroupIds.filter(id => file.groups.some(group => group.id === id))
    )
    if (memberships.includes(administratorsGroupId)) requireAdminManagement()
    const now = nowIso()
    const user: StoredUser = {
      id: randomUUID(),
      username: normalizedUsername,
      name: input.name?.trim() || normalizedUsername,
      groupIds: memberships,
      disabled: input.disabled ?? false,
      passwordChangeRequired: policy.newUsersChangePassword,
      sessionVersion: 1,
      avatarDataUrl: input.avatarDataUrl ?? null,
      accentColor: input.accentColor ?? defaultAccentColor,
      // An explicit choice by the creator is still a default from the new user's point of view.
      locale: input.locale ?? (await getWebSettings()).defaultLocale,
      localeSource: 'default',
      passwordHash: await hashPassword(password),
      mfaSecretEncrypted: null,
      mfaRecoveryCodeHashes: [],
      createdAt: now,
      updatedAt: now
    }
    file.users.push(user)
    return { value: toPublicUser(file, user) }
  })
  return value
}

const assertSupportedLocale = (locale: unknown) => {
  if (locale !== undefined && !isSupportedLocale(locale)) {
    throw new PublicActionError('Unsupported language.', { code: 'validation', status: 422 })
  }
}

/** An administrator's change keeps the language source, so the user can still get the browser suggestion. */
const applyUserUpdate = async (file: UsersFile, user: StoredUser, input: UserEditorInput, groupIds = user.groupIds) => {
  assertCanChangeAdministrator(file, user, { groupIds, disabled: input.disabled ?? user.disabled })

  // Validate everything before the first change so a refused update leaves the account untouched.
  const username = input.username?.trim()
  if (username !== undefined) {
    if (!username)
      throw new PublicActionError('Username is required.', {
        messageKey: 'errors.accounts.usernameRequired',
        code: 'validation',
        status: 422
      })
    if (
      file.users.some(
        item => item.id !== user.id && item.username.toLocaleLowerCase('en-US') === username.toLocaleLowerCase('en-US')
      )
    ) {
      throw new PublicActionError('Username already exists.', {
        messageKey: 'errors.accounts.usernameTaken',
        code: 'conflict',
        status: 409
      })
    }
  }
  const password = input.password?.trim() ? input.password : undefined
  if (password !== undefined) await assertPasswordMeetsPolicy(password)
  if (input.avatarDataUrl !== undefined) validateAvatarDataUrl(input.avatarDataUrl)
  if (input.accentColor !== undefined && !isAccentColor(input.accentColor)) {
    throw new PublicActionError('Unsupported accent color.', {
      messageKey: 'errors.accounts.unsupportedAccentColor',
      code: 'validation',
      status: 422
    })
  }
  assertSupportedLocale(input.locale)
  const passwordHash = password === undefined ? undefined : await hashPassword(password)

  if (username !== undefined) user.username = username
  if (passwordHash !== undefined) {
    user.passwordHash = passwordHash
    user.passwordChangeRequired = true
    user.sessionVersion += 1
  }
  if (input.name !== undefined) user.name = input.name.trim() || user.username
  user.groupIds = groupIds
  if (input.disabled !== undefined && input.disabled !== user.disabled) {
    user.disabled = input.disabled
    user.sessionVersion += 1
  }
  if (input.avatarDataUrl !== undefined) user.avatarDataUrl = input.avatarDataUrl
  if (input.accentColor !== undefined) user.accentColor = input.accentColor
  if (input.locale !== undefined) user.locale = input.locale

  user.updatedAt = nowIso()
  return toPublicUser(file, user)
}

const findUser = (file: UsersFile, id: string) => {
  const user = file.users.find(item => item.id === id)
  if (!user)
    throw new PublicActionError('User not found.', {
      messageKey: 'errors.accounts.userNotFound',
      code: 'not_found',
      status: 404
    })
  return user
}

const sameGroupOrder = (left: readonly string[], right: readonly string[]) =>
  left.length === right.length && left.every((id, index) => id === right[index])

/** Changes one account in `file`. Every refusal is thrown before the account changes. */
const updateUserIn = async (
  file: UsersFile,
  id: string,
  input: UserEditorInput,
  requireAdminManagement: () => void
) => {
  const user = findUser(file, id)
  const wasAdmin = user.groupIds.includes(administratorsGroupId)
  const groupIds = input.groupIds === undefined ? user.groupIds : validateGroupIds(file.groups, input.groupIds)
  const adminChanges = wasAdmin !== groupIds.includes(administratorsGroupId)
  const passwordResets = Boolean(input.password?.trim())
  const disabledChanges = (input.disabled ?? user.disabled) !== user.disabled
  if (adminChanges || (wasAdmin && (passwordResets || disabledChanges))) {
    requireAdminManagement()
  }
  // Group order sets permission precedence. A reset password or a disabled flag change ends the account's sessions.
  const accessChanges = !sameGroupOrder(user.groupIds, groupIds) || passwordResets || disabledChanges
  const value = await applyUserUpdate(file, user, input, groupIds)
  return { value, affectedOwners: accessChanges ? [id] : [] }
}

/** Removes one account from `file`. Every refusal is thrown before the account is removed. */
const deleteUserIn = (file: UsersFile, id: string, requireAdminManagement: () => void) => {
  const user = findUser(file, id)
  if (user.groupIds.includes(administratorsGroupId)) requireAdminManagement()
  assertCanChangeAdministrator(file, user, { groupIds: [], disabled: true })
  file.users = file.users.filter(item => item.id !== id)
  return { value: toPublicUser(file, user), affectedOwners: [id], deletedOwners: [id] }
}

const updateUser = (id: string, input: UserEditorInput, administrator: DirectoryMutation) =>
  mutateAdministratorUsersFile(administrator, (file, requireAdminManagement) =>
    updateUserIn(file, id, input, requireAdminManagement)
  )

const deleteUser = (id: string, administrator: DirectoryMutation) =>
  mutateAdministratorUsersFile(administrator, (file, requireAdminManagement) =>
    deleteUserIn(file, id, requireAdminManagement)
  )

/** Deletes several accounts in one write. Each id reports its own outcome. */
const deleteUsers = (ids: readonly string[], administrator: DirectoryMutation) =>
  mutateAdministratorUsersFile(administrator, (file, requireAdminManagement) =>
    settleEachInDirectory(ids, id => deleteUserIn(file, id, requireAdminManagement))
  )

/** Disables or enables several accounts in one write. Each id reports its own outcome. */
const setUsersDisabled = (ids: readonly string[], disabled: boolean, administrator: DirectoryMutation) =>
  mutateAdministratorUsersFile(administrator, (file, requireAdminManagement) =>
    settleEachInDirectory(ids, id => updateUserIn(file, id, { disabled }, requireAdminManagement))
  )

export const userAccountService = {
  createUser,
  deleteUser,
  deleteUsers,
  setUsersDisabled,
  setUserDisabled: (id: string, disabled: boolean, administrator: DirectoryMutation) =>
    updateUser(id, { disabled }, administrator),
  updateUser,
  updateOwnProfile: async (
    id: string,
    { avatarDataUrl, accentColor, locale }: Pick<UserEditorInput, 'avatarDataUrl' | 'accentColor' | 'locale'>
  ) => {
    if (avatarDataUrl !== undefined && !readAccountPolicy().usersEditAvatar) {
      throw new PublicActionError('Your administrator manages profile photos.', {
        messageKey: 'errors.accounts.avatarManagedByAdmin',
        code: 'forbidden',
        status: 403
      })
    }
    return mutateUsersFile(async file => {
      const user = findUser(file, id)
      const updated = await applyUserUpdate(file, user, { avatarDataUrl, accentColor, locale })
      if (locale === undefined) return updated
      // A language the user picks is their own choice, so the browser suggestion stops.
      user.localeSource = 'user'
      return toPublicUser(file, user)
    })
  },
  /** Answers the browser suggestion with "keep": the current language becomes the user's own choice. */
  keepCurrentLocale: (id: string) =>
    mutateUsersFile(file => {
      const user = findUser(file, id)
      if (user.localeSource !== 'user') {
        user.localeSource = 'user'
        user.updatedAt = nowIso()
      }
      return toPublicUser(file, user)
    })
}
