'use client'

import { useId, type ReactNode } from 'react'
import { IconCheck, IconChevronRight, IconLogout } from '@tabler/icons-react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { useTheme } from 'next-themes'
import { focusRingClassName } from '@/components/ui/surface'
import { useSavedLanguage } from '@/hooks/use-saved-language'
import { localeNames, locales } from '@/i18n/locales'
import { signOut } from '@/lib/http/account-session'
import { cn } from '@/lib/utils'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { useThemeTransition } from '@/shared/model/theme/use-theme-transition'
import { areaNavigation } from '@/shared/navigation/navigation'
import { variantStyles } from '../protected-navigation-config'
import { handleShellLink, type ShellNavigationHandler } from '../shell-navigation-handler'
import { AccountAvatar } from './account-details'
import { AccountThemeSwatch, accountThemeOptions } from './account-theme'
import type { ShellUser } from '@/shared/contracts/shell-user'

const styles = variantStyles.drawer

const ChoiceFieldset = <T extends string>({
  legend,
  options,
  selected,
  onSelect
}: {
  legend: string
  options: { value: T; label: string; lang?: string; swatch?: ReactNode }[]
  selected: T
  onSelect: (value: T) => void
}) => {
  const inputName = useId()
  return (
    <fieldset className='min-w-0'>
      <legend className='px-1 pb-2 text-sm font-medium'>{legend}</legend>
      <div className='grid grid-cols-2 gap-1'>
        {options.map(({ value, label, lang, swatch }) => (
          <label
            key={value}
            lang={lang}
            className='group flex min-h-11 min-w-0 cursor-pointer items-center gap-2 rounded-control bg-control px-2.5 text-sm text-foreground hover:bg-control-hover has-checked:bg-primary/14 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring/40'
          >
            <input
              className='sr-only'
              type='radio'
              name={inputName}
              value={value}
              checked={selected === value}
              onChange={() => onSelect(value)}
            />
            {swatch}
            <span className='min-w-0 break-words'>{label}</span>
            <IconCheck
              aria-hidden='true'
              className='invisible ml-auto size-4 shrink-0 text-primary group-has-checked:visible'
            />
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export const MobileAccount = ({
  user,
  pathname,
  onNavigate
}: {
  user: ShellUser
  pathname: string
  onNavigate: ShellNavigationHandler
}) => {
  const t = useTranslations('shell.account')
  const pageName = useTranslations('shell.navigation.pages')
  const { isFeatureEnabled } = useFeatureFlags()
  const tCommon = useTranslations('common')
  const { theme } = useTheme()
  const setTheme = useThemeTransition()
  const language = useSavedLanguage(useLocale(), user.localeSource)

  return (
    <section
      aria-label={t('title')}
      className='px-4 pt-1 pb-4'
    >
      <p className='flex min-h-12 min-w-0 items-center gap-2 px-2 pb-1 text-sm font-medium'>
        <span className={styles.iconWrap}>
          <AccountAvatar user={user} />
        </span>
        <span className='min-w-0 truncate'>{user.name || t('title')}</span>
      </p>
      <ul className='flex flex-col'>
        {areaNavigation('/account/preferences', user, isFeatureEnabled).map(({ href, title, Icon }) => {
          const label = pageName(title)
          return (
            <li key={href}>
              <Link
                href={href}
                className={cn(styles.item, focusRingClassName, pathname === href && styles.activeItem)}
                aria-current={pathname === href ? 'page' : undefined}
                onNavigate={handleShellLink(onNavigate, href, label)}
              >
                <span className={cn(styles.iconWrap, 'text-foreground-muted')}>
                  <Icon
                    className={styles.icon}
                    aria-hidden='true'
                  />
                </span>
                {label}
                <IconChevronRight
                  aria-hidden='true'
                  className='ml-auto size-4 shrink-0 text-foreground-muted'
                />
              </Link>
            </li>
          )
        })}
        <li className='px-1 pt-2 pb-3'>
          <ChoiceFieldset
            legend={tCommon('language.label')}
            options={locales.map(locale => ({ value: locale, label: localeNames[locale], lang: locale }))}
            selected={language.locale}
            onSelect={locale => void language.changeLocale(locale)}
          />
        </li>
        <li className='px-1 pt-2 pb-3'>
          <ChoiceFieldset
            legend={t('theme')}
            options={accountThemeOptions.map(({ value }) => ({
              value,
              label: t(`themes.${value}`),
              swatch: <AccountThemeSwatch theme={value} />
            }))}
            selected={theme ?? 'dark'}
            onSelect={setTheme}
          />
        </li>
        <li className='border-t border-surface-border/50 pt-1'>
          <button
            type='button'
            className={cn(styles.item, focusRingClassName, 'w-full text-left')}
            onClick={() => void signOut()}
          >
            <span className={cn(styles.iconWrap, 'text-foreground-muted')}>
              <IconLogout
                aria-hidden='true'
                className={styles.icon}
              />
            </span>
            {t('logOut')}
          </button>
        </li>
      </ul>
    </section>
  )
}
