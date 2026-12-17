import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { isCurrentAccountSession } from './account-sessions'
import { discardInitialAdminPasswordFile } from './initial-admin-password-file'
import { hashPassword, verifyPassword } from './password-hashing'
import { assertPasswordMeetsPolicy } from './password-policy'
import { canSkipRequiredPasswordChange, nowIso, toPublicUser } from './user-model'
import { mutateUsersFile } from './user-store'
import type { AccountSessionIdentity } from './session-identity'

const changeOwnPassword = async (id: string, currentPassword: string, newPassword: string) => {
  await mutateUsersFile(async file => {
    const user = file.users.find(item => item.id === id)
    if (!user)
      throw new PublicActionError('User not found.', {
        messageKey: 'errors.accounts.userNotFound',
        code: 'not_found',
        status: 404
      })
    if (!(await verifyPassword(currentPassword, user.passwordHash))) {
      throw new PublicActionError('Current password is incorrect.', {
        messageKey: 'errors.password.currentIncorrect',
        code: 'validation',
        status: 422
      })
    }
    await assertPasswordMeetsPolicy(newPassword)
    user.passwordHash = await hashPassword(newPassword)
    user.passwordChangeRequired = false
    user.sessionVersion += 1
    user.updatedAt = nowIso()
  }, id)
  await discardInitialAdminPasswordFile(id)
}

const completeRequiredPasswordChange = async (id: string, currentPassword: string, newPassword: string) => {
  const changed = await mutateUsersFile(async file => {
    const user = file.users.find(item => item.id === id)
    if (!user)
      throw new PublicActionError('User not found.', {
        messageKey: 'errors.accounts.userNotFound',
        code: 'not_found',
        status: 404
      })
    if (!user.passwordChangeRequired) {
      throw new PublicActionError('Password change is not required for this account.', {
        messageKey: 'errors.password.changeNotRequired',
        code: 'conflict',
        status: 409
      })
    }
    if (!(await verifyPassword(currentPassword, user.passwordHash))) {
      throw new PublicActionError('Current password is incorrect.', {
        messageKey: 'errors.password.currentIncorrect',
        code: 'validation',
        status: 422
      })
    }
    await assertPasswordMeetsPolicy(newPassword)
    if (newPassword === currentPassword) {
      throw new PublicActionError('New password must be different from the current password.', {
        messageKey: 'errors.password.mustDiffer',
        code: 'validation',
        status: 422
      })
    }
    user.passwordHash = await hashPassword(newPassword)
    user.passwordChangeRequired = false
    user.sessionVersion += 1
    user.updatedAt = nowIso()
    return toPublicUser(file, user)
  }, id)
  await discardInitialAdminPasswordFile(id)
  return changed
}

const skipRequiredPasswordChange = (identity: AccountSessionIdentity) =>
  mutateUsersFile(file => {
    const user = file.users.find(account => account.id === identity.userId)
    if (!user || !canSkipRequiredPasswordChange(user) || !isCurrentAccountSession(user, identity)) {
      throw new PublicActionError('You cannot skip this password change.', {
        messageKey: 'errors.password.cannotSkip',
        code: 'forbidden',
        status: 403
      })
    }
    if (user.passwordChangeRequired) {
      user.passwordChangeRequired = false
      user.updatedAt = nowIso()
    }
  })

export const userPasswordService = { changeOwnPassword, completeRequiredPasswordChange, skipRequiredPasswordChange }
