'use client'

import { useState } from 'react'
import { IconLanguage } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { localeNames, locales, type Locale } from '@/i18n/locales'
import { setLoginLocaleAction } from '@/server/users/actions/locale-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'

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
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type='button'
          variant='ghost'
          size='icon-md'
          aria-label={tCommon('language.label')}
          disabled={pending !== null}
        >
          <IconLanguage className='size-5' />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='end'>
        <DropdownMenuRadioGroup
          value={pending ?? pageLocale}
          onValueChange={value => {
            const locale = locales.find(option => option === value)
            if (locale) void changeLocale(locale)
          }}
        >
          {locales.map(locale => (
            <DropdownMenuRadioItem
              key={locale}
              value={locale}
              lang={locale}
            >
              {localeNames[locale]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
