'use client'

import { useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { hasOpenErrorToast, toast } from '@/hooks/use-toast'
import { matchBrowserLocale, shouldSuggestLocale } from '@/i18n/locale-policy'
import { localeSuggestionMessages } from '@/i18n/locale-suggestion-messages'
import { locales, type Locale, type LocaleSource } from '@/i18n/locales'
import { keepCurrentLocaleAction, updateCurrentLocaleAction } from '@/server/users/actions/locale-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'

const toastId = 'locale-suggestion'

/** Closing the suggestion without answering silences it in this browser only. */
const dismissalKey = (userId: string, locale: Locale) => `rebroid:locale-suggestion:${userId}:${locale}`

const browserLanguages = () => (navigator.languages?.length ? navigator.languages : [navigator.language])

const isDismissed = (key: string) => {
  try {
    return window.localStorage.getItem(key) !== null
  } catch {
    return false
  }
}

const rememberDismissal = (key: string) => {
  try {
    window.localStorage.setItem(key, 'dismissed')
  } catch {
    // Without storage the suggestion simply returns on the next page load.
  }
}

const onFullScreenPage = (pathname: string | null) =>
  Boolean(pathname?.startsWith('/viewer') || document.fullscreenElement)

/** Offers once per page load to switch to the browser's language, written in that language. */
export const LocaleSuggestion = ({
  userId,
  localeSource,
  inForcedPasswordChange
}: {
  userId: string
  localeSource: LocaleSource
  inForcedPasswordChange: boolean
}) => {
  const currentLocale = useLocale()
  const t = useTranslations('localeSuggestion')
  const failureText = useFailureText()
  const pathname = usePathname()
  const shown = useRef(false)

  useEffect(() => {
    if (shown.current) return
    const browserMatch = matchBrowserLocale(browserLanguages(), locales)
    const key = browserMatch && dismissalKey(userId, browserMatch)
    const suggest = shouldSuggestLocale({
      signedIn: true,
      inForcedPasswordChange,
      localeSource,
      currentLocale,
      browserMatch,
      dismissed: key ? isDismissed(key) : false,
      onFullScreenPage: onFullScreenPage(pathname)
    })
    if (!suggest || !browserMatch || !key) return

    const suggested = localeSuggestionMessages[browserMatch]
    let answered = false
    const answer = (save: () => Promise<Parameters<typeof unwrapActionResult>[0]>) => {
      answered = true
      void save()
        .then(unwrapActionResult)
        .catch((error: unknown) => failureText.toast(t('saveFailed'), error))
    }

    const show = () => {
      if (shown.current || hasOpenErrorToast()) return
      shown.current = true
      toast({
        id: toastId,
        title: <span lang={browserMatch}>{suggested.available}</span>,
        timeout: 0,
        action: {
          label: <span lang={browserMatch}>{suggested.switch}</span>,
          onClick: () => answer(() => updateCurrentLocaleAction(browserMatch))
        },
        secondaryAction: { label: t('keep'), onClick: () => answer(keepCurrentLocaleAction) },
        onClose: () => {
          if (!answered) rememberDismissal(key)
        }
      })
    }
    // After the first commit, so the toaster, mounted later in the root layout, is listening.
    const timer = window.setTimeout(show, 0)
    return () => window.clearTimeout(timer)
  }, [currentLocale, failureText, inForcedPasswordChange, localeSource, pathname, t, userId])

  return null
}
