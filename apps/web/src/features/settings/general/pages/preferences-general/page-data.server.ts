import { getCurrentUser } from '@/server/auth/authorization'
import { readAccountPolicy } from '@/server/persistence/account-policy-repository'

export const getPreferencesGeneralPageData = async () => {
  const { name, avatarDataUrl, accentColor, locale, localeSource } = await getCurrentUser()
  return {
    user: { name, avatarDataUrl, accentColor, locale, localeSource, canEditAvatar: readAccountPolicy().usersEditAvatar }
  }
}
