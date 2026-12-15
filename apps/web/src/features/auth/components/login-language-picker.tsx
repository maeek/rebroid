'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { setLoginLocaleAction } from '@/server/users/actions/locale-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { LanguageSelect } from '@/shared/ui/language/language-select'
import type { Locale } from '@/i18n/locales'

/** Changes the sign-in page's language for this browser only. After sign-in the account's language applies. */
export const LoginLanguagePicker = () => {
  const router = useRouter()
  const pageLocale = useLocale()
  const tCommon = useTranslations('common')
  const t = useTranslations('auth')
  const failureText = useFailureText()
  const [pending, setPending] = useState<Locale | null>(null)

  const changeLocale = async (locale: Locale) => {
    if (pending || locale === pageLocale) return
    setPending(locale)
    try {
      unwrapActionResult(await setLoginLocaleAction(locale))
      router.refresh()
    } catch (error) {
      toast({ title: t('languagePicker.saveFailed'), ...failureText.toastFields(error), variant: 'danger' })
    } finally {
      setPending(null)
    }
  }

  return (
    <LanguageSelect
      label={tCommon('language.label')}
      value={pending ?? pageLocale}
      onValueChange={locale => void changeLocale(locale)}
      disabled={pending !== null}
      size='sm'
      className='w-auto'
    />
  )
}
