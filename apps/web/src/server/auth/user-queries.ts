import { randomUUID } from 'node:crypto'
import 'server-only'
import { disableInactiveAccounts, isAccountInactive } from './account-inactivity'
import { clearAccountAttempts, consumeAccountAttempt, consumeTotpCode } from './login-security'
import { hashRecoveryCode } from './mfa-crypto'
import { hashPassword, verifyPassword } from './password-hashing'
import { toPublicUser } from './user-model'
import { mutateUsersFile, readUsersFile } from './user-store'
import type { StoredUser } from './user-model'

const dummyPasswordHash = hashPassword(randomUUID())

export const listUsernamesById = async () =>
  new Map((await readUsersFile()).users.map(user => [user.id, user.username]))

export const listGroups = async () => (await readUsersFile()).groups

export const getUserById = async (id: string) => {
  const file = await readUsersFile(id)
  const user = file.users.find(item => item.id === id)
  return user ? toPublicUser(file, user) : null
}

const verifyAccountPassword = async (username: string, password: string) => {
  const file = await readUsersFile()
  const normalizedUsername = username.trim().toLocaleLowerCase('en-US')
  const user = file.users.find(item => item.username.toLocaleLowerCase('en-US') === normalizedUsername)
  const passwordMatches = await verifyPassword(password, user?.passwordHash ?? (await dummyPasswordHash))
  if (!user || user.disabled || !passwordMatches) return null
  // An account past the inactivity limit is disabled now rather than at the next hourly check.
  if (isAccountInactive(user)) {
    await disableInactiveAccounts(Date.now(), user.id)
    return null
  }
  return user
}

/** Re-verifies a signed-in account's password before a sensitive action. */
export const verifyUserPassword = async (userId: string, password: string) => {
  const user = (await readUsersFile(userId)).users.find(item => item.id === userId)
  const passwordMatches = await verifyPassword(password, user?.passwordHash ?? (await dummyPasswordHash))
  return Boolean(user && !user.disabled && passwordMatches)
}

const consumeRecoveryCode = async (user: StoredUser, code: string) => {
  const recoveryHash = hashRecoveryCode(user.id, code)
  if (!user.mfaRecoveryCodeHashes.includes(recoveryHash)) return false
  return mutateUsersFile(current => {
    const currentUser = current.users.find(item => item.id === user.id)
    const currentIndex = currentUser?.mfaRecoveryCodeHashes.indexOf(recoveryHash) ?? -1
    if (!currentUser || currentIndex < 0) return false
    currentUser.mfaRecoveryCodeHashes.splice(currentIndex, 1)
    return true
  })
}

/** The account that the password belongs to, once it also gave a code if it uses MFA. Null for a wrong one of either. */
export const authenticate = async (username: string, password: string, mfaCode?: string) => {
  const user = await verifyAccountPassword(username, password)
  if (!user) return null
  if (user.mfaSecretEncrypted) {
    const code = mfaCode?.trim()
    if (!code) return { codeRequired: true, id: user.id, name: user.name } as const
    const mayTryCode = consumeAccountAttempt('sign-in-code', user.id)
    const codeAccepted =
      (mayTryCode && consumeTotpCode(user.id, user.mfaSecretEncrypted, code)) ||
      // Too long to guess, so it still lets the owner in while someone with the password uses up the attempts.
      (await consumeRecoveryCode(user, code))
    if (!codeAccepted) return mayTryCode ? null : ({ codeLocked: true, id: user.id, name: user.name } as const)
    clearAccountAttempts('sign-in-code', user.id)
  }
  return {
    codeRequired: false,
    id: user.id,
    name: user.name,
    locale: user.locale,
    passwordChangeRequired: user.passwordChangeRequired,
    sessionVersion: user.sessionVersion
  } as const
}
