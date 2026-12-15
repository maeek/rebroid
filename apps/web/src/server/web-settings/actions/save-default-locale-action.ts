'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { locales, type Locale } from '@/i18n/locales'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { saveWebSettings } from '../store'

const unsupportedLanguageMessage = 'Choose a supported language.'
const defaultLocaleInput = z.strictObject({ defaultLocale: z.enum(locales) })

/** Sets the language new accounts start with. Existing accounts keep theirs. */
export const saveDefaultLocaleAction = async (settings: { defaultLocale: Locale }) =>
  runSafeAction(
    async () => {
      const input = parseActionInput(defaultLocaleInput, settings, {
        message: unsupportedLanguageMessage,
        fieldMessages: { defaultLocale: unsupportedLanguageMessage }
      })
      const admin = await requireAdmin()
      const saved = await saveWebSettings(input)
      recordAuditEvent({
        actorUserId: admin.id,
        actorLabel: auditActorLabel(admin),
        category: 'settings',
        action: 'settings.web.update',
        resourceType: 'web_settings',
        details: { defaultLocale: saved.defaultLocale }
      })
      // Signed-out pages fall back to the instance default.
      revalidatePath('/', 'layout')
      return { defaultLocale: saved.defaultLocale }
    },
    { fallbackMessage: 'Could not save the default language.', logLabel: 'saveDefaultLocaleAction failed' }
  )
