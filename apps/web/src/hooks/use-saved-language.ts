import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { keepCurrentLocaleAction, updateCurrentLocaleAction } from '@/server/users/actions/locale-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { useFailureText } from './use-failure-text'
import { toast } from './use-toast'
import { useValueChange } from './use-value-change'
import type { Locale, LocaleSource } from '@/i18n/locales'

/** Saves the language as soon as it is picked, then refreshes so the shell renders in it. */
export const useSavedLanguage = (savedLocale: Locale, localeSource: LocaleSource = 'default') => {
  const router = useRouter()
  const t = useTranslations('sharedUi.accountLanguage')
  const failureText = useFailureText()
  const [locale, setLocale] = useState(savedLocale)
  const [saving, setSaving] = useState(false)
  useValueChange([savedLocale], () => setLocale(savedLocale))

  const changeLocale = async (nextLocale: Locale) => {
    const sameLocale = nextLocale === locale
    // Keeping the current language still settles the browser suggestion until the user has chosen one.
    if (saving || (sameLocale && localeSource === 'user')) return
    const previousLocale = locale
    setLocale(nextLocale)
    setSaving(true)
    try {
      unwrapActionResult(sameLocale ? await keepCurrentLocaleAction() : await updateCurrentLocaleAction(nextLocale))
      router.refresh()
    } catch (error) {
      setLocale(previousLocale)
      toast({ title: t('saveFailed'), ...failureText.toastFields(error), variant: 'danger' })
    } finally {
      setSaving(false)
    }
  }

  return { locale, saving, changeLocale }
}
