'use client'

import { useEffect } from 'react'
import { useLocale } from 'next-intl'
import { z } from 'zod'
import { en, pl, zhCN } from 'zod/locales'
import type { Locale } from './locales'

const zodLocales: Record<Locale, () => Parameters<typeof z.config>[0]> = { en, pl, zh: zhCN }

/**
 * Gives client-side Zod issues the default messages of the active language. It runs only in the browser: the server
 * shares one Zod configuration between requests, so server-validated messages keep their English wording.
 */
export function ZodErrorMap() {
  const locale = useLocale()
  useEffect(() => {
    z.config(zodLocales[locale]())
    return () => {
      z.config(en())
    }
  }, [locale])
  return null
}
