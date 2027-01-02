'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import {
  IconArrowLeft,
  IconChevronDown,
  IconChevronRight,
  IconLanguage,
  IconLogout,
  IconSunMoon
} from '@tabler/icons-react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { useTheme } from 'next-themes'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { focusRingClassName } from '@/components/ui/surface'
import { useSavedLanguage } from '@/hooks/use-saved-language'
import { localeNames, locales } from '@/i18n/locales'
import { signOut } from '@/lib/http/account-session'
import { cn } from '@/lib/utils'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { useThemeTransition } from '@/shared/model/theme/use-theme-transition'
import { areaNavigation } from '@/shared/navigation/navigation'
import { AccountAvatar } from './account-details'
import { AccountThemeSwatch, accountThemeOptions } from './account-theme'
import type { NavigationPopupPosition } from './popup-position'
import type { ShellUser } from '@/shared/contracts/shell-user'

type Submenu = 'theme' | 'language'

const submenuRadioItem = (popup: HTMLElement | null) =>
  popup?.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]') ??
  popup?.querySelector<HTMLElement>('[role="menuitemradio"]')

const BackToMenuItem = ({ label, onBack }: { label: string; onBack: () => void }) => {
  const t = useTranslations('shell.account')
  return (
    <DropdownMenuItem
      aria-label={t('backToMenu')}
      className='min-h-8'
      closeOnClick={false}
      onClick={onBack}
    >
      <IconArrowLeft className='size-3.5 text-foreground-muted' /> {label}
    </DropdownMenuItem>
  )
}

export const NavigationAccount = ({
  initialUser,
  popupPosition,
  showName = false
}: {
  initialUser: ShellUser
  popupPosition: NavigationPopupPosition
  showName?: boolean
}) => {
  const t = useTranslations('shell.account')
  const pageName = useTranslations('shell.navigation.pages')
  const { isFeatureEnabled } = useFeatureFlags()
  const tCommon = useTranslations('common')
  const { theme } = useTheme()
  const setTheme = useThemeTransition()
  const language = useSavedLanguage(useLocale(), initialUser.localeSource)
  const selectedTheme = accountThemeOptions.find(option => option.value === (theme ?? 'dark'))
  const [submenu, setSubmenu] = useState<Submenu | null>(null)
  const accountTrigger = useRef<HTMLButtonElement>(null)
  const popup = useRef<HTMLDivElement>(null)
  const themeItem = useRef<HTMLDivElement>(null)
  const languageItem = useRef<HTMLDivElement>(null)
  const returnToSubmenu = useRef<Submenu | null>(null)
  const returnToAccountTrigger = useRef(false)

  const returnedItem = (from: Submenu | null) => {
    if (from === 'language') return languageItem.current
    return themeItem.current
  }

  const showAccountMenu = () => {
    returnToSubmenu.current = submenu
    setSubmenu(null)
  }

  useLayoutEffect(() => {
    const returnedFrom = returnToSubmenu.current
    if (!submenu && !returnedFrom) return
    returnToSubmenu.current = null
    // Base UI registers the new items before focus can update its arrow-key position.
    const focusFrame = requestAnimationFrame(() => {
      const focusItem = submenu ? submenuRadioItem(popup.current) : returnedItem(returnedFrom)
      focusItem?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(focusFrame)
  }, [submenu])

  return (
    <DropdownMenu
      onOpenChange={(open, details) => {
        if (open) {
          returnToAccountTrigger.current = false
          setSubmenu(null)
        } else if (details.reason === 'escape-key') {
          if (submenu) {
            details.cancel()
            showAccountMenu()
          } else {
            returnToAccountTrigger.current = true
          }
        }
      }}
      onOpenChangeComplete={open => {
        if (!open && returnToAccountTrigger.current) {
          returnToAccountTrigger.current = false
          accountTrigger.current?.focus({ preventScroll: true })
        }
      }}
    >
      <DropdownMenuTrigger
        ref={accountTrigger}
        aria-label={showName && initialUser.name ? t('named', { name: initialUser.name }) : t('title')}
        className={cn(
          'group/account touch-control inline-flex h-10 shrink-0 items-center rounded-control text-foreground hover:bg-control-hover hover:text-foreground data-[popup-open]:bg-control-hover',
          showName ? 'w-full min-w-0 gap-2 px-2 text-left text-sm' : 'w-10 justify-center',
          focusRingClassName
        )}
      >
        <AccountAvatar user={initialUser} />
        {showName ? (
          <>
            <span className='min-w-0 flex-1 truncate'>{initialUser.name || t('title')}</span>
            <IconChevronDown
              aria-hidden='true'
              className='size-3.5 shrink-0 text-foreground-muted motion-safe:transition-transform group-data-[popup-open]/account:rotate-180'
            />
          </>
        ) : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        {...popupPosition}
        ref={popup}
        className={cn(
          'scrollbar-thin max-h-(--available-height) overflow-y-auto transform-gpu overscroll-contain border-0 bg-surface-elevated',
          showName ? 'w-(--anchor-width) min-w-0' : 'w-48'
        )}
        onKeyDown={event => {
          if (submenu && event.key === 'ArrowLeft') {
            event.preventDefault()
            showAccountMenu()
          }
        }}
      >
        {submenu === 'theme' ? (
          <>
            <BackToMenuItem
              label={t('theme')}
              onBack={showAccountMenu}
            />
            <DropdownMenuRadioGroup
              aria-label={t('theme')}
              value={selectedTheme?.value}
              onValueChange={value => {
                const pickedTheme = accountThemeOptions.find(option => option.value === value)
                if (pickedTheme) setTheme(pickedTheme.value)
              }}
            >
              {accountThemeOptions.map(({ value }) => (
                <DropdownMenuRadioItem
                  key={value}
                  value={value}
                  closeOnClick={false}
                  className='min-h-8'
                >
                  <AccountThemeSwatch theme={value} /> {t(`themes.${value}`)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </>
        ) : null}
        {submenu === 'language' ? (
          <>
            <BackToMenuItem
              label={tCommon('language.label')}
              onBack={showAccountMenu}
            />
            <DropdownMenuRadioGroup
              aria-label={tCommon('language.label')}
              value={language.locale}
              onValueChange={value => {
                const pickedLocale = locales.find(option => option === value)
                if (pickedLocale) void language.changeLocale(pickedLocale)
              }}
            >
              {locales.map(locale => (
                <DropdownMenuRadioItem
                  key={locale}
                  value={locale}
                  lang={locale}
                  closeOnClick={false}
                  className='min-h-8'
                >
                  {localeNames[locale]}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </>
        ) : null}
        {submenu === null ? (
          <>
            {areaNavigation('/account/preferences', initialUser, isFeatureEnabled).map(({ href, title, Icon }) => (
              <DropdownMenuItem
                asChild
                key={href}
              >
                <Link href={href}>
                  <Icon className='size-3.5 text-foreground-muted' /> {pageName(title)}
                </Link>
              </DropdownMenuItem>
            ))}
            <DropdownMenuItem
              ref={languageItem}
              label={tCommon('language.label')}
              closeOnClick={false}
              onClick={() => setSubmenu('language')}
              onKeyDown={event => {
                if (event.key === 'ArrowRight') {
                  event.preventDefault()
                  setSubmenu('language')
                }
              }}
            >
              <IconLanguage className='size-3.5 text-foreground-muted' /> {tCommon('language.label')}
              <span className='ml-auto text-foreground-muted'>{localeNames[language.locale]}</span>
              <IconChevronRight className='size-3.5 text-foreground-muted' />
            </DropdownMenuItem>
            <DropdownMenuItem
              ref={themeItem}
              label={t('theme')}
              closeOnClick={false}
              onClick={() => setSubmenu('theme')}
              onKeyDown={event => {
                if (event.key === 'ArrowRight') {
                  event.preventDefault()
                  setSubmenu('theme')
                }
              }}
            >
              <IconSunMoon className='size-3.5 text-foreground-muted' /> {t('theme')}
              <span className='ml-auto min-w-0 truncate text-foreground-muted'>
                {selectedTheme ? t(`themes.${selectedTheme.value}`) : null}
              </span>
              <IconChevronRight className='size-3.5 text-foreground-muted' />
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => void signOut()}>
              <IconLogout className='size-3.5 text-foreground-muted' /> {t('logOut')}
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
