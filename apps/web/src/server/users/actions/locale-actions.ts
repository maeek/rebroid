'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { locales, type Locale } from '@/i18n/locales'
import { runSafeAction } from '@/server/actions/safe-action'
import { getCurrentUser } from '@/server/auth/authorization'
import { userService } from '@/server/auth/user'
import { parseActionInput } from '@/server/auth/user-action-inputs'
import { writeLocaleCookie } from '@/server/preferences/locale-cookie'

const localeSchema = z.enum(locales)
const unsupportedLanguageMessage = 'Choose a supported language.'

const parseLocale = (locale: unknown) => parseActionInput(localeSchema, locale, unsupportedLanguageMessage)

/** Saves the signed-in user's own language choice. */
export const updateCurrentLocaleAction = async (locale: Locale) =>
  runSafeAction(
    async () => {
      const parsed = parseLocale(locale)
      const user = await getCurrentUser()
      const updated = await userService.updateOwnProfile(user.id, { locale: parsed })
      await writeLocaleCookie(updated.locale)
      revalidatePath('/', 'layout')
      return updated
    },
    { fallbackMessage: 'Could not save the language.', logLabel: 'updateCurrentLocaleAction failed' }
  )

/** Answers the browser language suggestion with "keep": the current language becomes the user's choice. */
export const keepCurrentLocaleAction = async () =>
  runSafeAction(
    async () => {
      const user = await getCurrentUser()
      return userService.keepCurrentLocale(user.id)
    },
    { fallbackMessage: 'Could not save the language.', logLabel: 'keepCurrentLocaleAction failed' }
  )

/** The login page's language picker. Needs no account and only remembers the language in this browser. */
export const setLoginLocaleAction = async (locale: Locale) =>
  runSafeAction(
    async () => {
      const parsed = parseLocale(locale)
      await writeLocaleCookie(parsed)
      return { locale: parsed }
    },
    { fallbackMessage: 'Could not change the language.', logLabel: 'setLoginLocaleAction failed' }
  )
