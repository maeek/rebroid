'use client'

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
import { useAction } from '@/hooks/use-action'
import { localeNames, locales, type Locale } from '@/i18n/locales'
import { setLoginLocaleAction } from '@/server/users/actions/locale-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'

/** Changes the sign-in page's language for this browser only. After sign-in the account's language applies. */
export const LoginLanguagePicker = () => {
  const router = useRouter()
  const pageLocale = useLocale()
  const tCommon = useTranslations('common')
  const t = useTranslations('auth')
  const { run, pending, pendingKey } = useAction<Locale>()

  const changeLocale = async (locale: Locale) => {
    if (locale === pageLocale) return
    await run(
      async () => {
        unwrapActionResult(await setLoginLocaleAction(locale))
        router.refresh()
      },
      { key: locale, failed: t('languagePicker.saveFailed') }
    )
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type='button'
          variant='ghost'
          size='icon-md'
          aria-label={tCommon('language.label')}
          disabled={pending}
        >
          <IconLanguage className='size-5' />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='end'>
        <DropdownMenuRadioGroup
          value={pendingKey ?? pageLocale}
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
