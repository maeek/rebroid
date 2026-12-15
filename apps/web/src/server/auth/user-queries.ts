import { createHash, randomUUID } from 'node:crypto'
import 'server-only'
import { consumePersistentRateLimit } from '@/server/persistence/auth-security-repository'
import { disableInactiveAccounts, isAccountInactive } from './account-inactivity'
import { decryptMfaSecret, hashRecoveryCode, verifyTotp } from './mfa-crypto'
import { hashPassword, passwordHashNeedsUpgrade, verifyPassword } from './password-hashing'
import { toPublicUser } from './user-model'
import { mutateUsersFile, readUsersFile } from './user-store'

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

export const verifyPrimaryCredentials = async (username: string, password: string) => {
  const user = await verifyAccountPassword(username, password)
  if (!user) return null
  return {
    userId: user.id,
    userLabel: user.name,
    mfaRequired: Boolean(user.mfaSecretEncrypted),
    passwordChangeRequired: user.passwordChangeRequired
  }
}

export const authenticate = async (username: string, password: string, mfaCode?: string) => {
  const user = await verifyAccountPassword(username, password)
  if (!user) return null
  if (user.mfaSecretEncrypted) {
    const code = mfaCode?.trim() ?? ''
    const totpValid = verifyTotp(decryptMfaSecret(user.mfaSecretEncrypted), code)
    const recoveryHash = hashRecoveryCode(user.id, code)
    const recoveryIndex = user.mfaRecoveryCodeHashes.indexOf(recoveryHash)
    if (!totpValid && recoveryIndex < 0) return null
    if (totpValid) {
      const replayKey = createHash('sha256')
        .update(`totp:${user.id}:${user.mfaSecretEncrypted}:${code.replaceAll(/\s/g, '')}`)
        .digest('hex')
      if (!consumePersistentRateLimit(replayKey, 1, 90_000)) return null
    } else {
      const consumed = await mutateUsersFile(current => {
        const currentUser = current.users.find(item => item.id === user.id)
        const currentIndex = currentUser?.mfaRecoveryCodeHashes.indexOf(recoveryHash) ?? -1
        if (!currentUser || currentIndex < 0) return false
        currentUser.mfaRecoveryCodeHashes.splice(currentIndex, 1)
        return true
      })
      if (!consumed) return null
    }
  }
  if (passwordHashNeedsUpgrade(user.passwordHash)) {
    const upgradedHash = await hashPassword(password)
    await mutateUsersFile(current => {
      const currentUser = current.users.find(item => item.id === user.id)
      if (currentUser?.passwordHash === user.passwordHash) currentUser.passwordHash = upgradedHash
    })
  }
  return {
    id: user.id,
    name: user.name,
    email: null,
    image: user.avatarDataUrl,
    accentColor: user.accentColor,
    locale: user.locale,
    localeSource: user.localeSource,
    passwordChangeRequired: user.passwordChangeRequired,
    sessionVersion: user.sessionVersion
  }
}
