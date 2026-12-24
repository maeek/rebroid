'use client'

import { Suspense, use, type PropsWithChildren } from 'react'
import dynamic from 'next/dynamic'
import { NextIntlClientProvider, useLocale } from 'next-intl'
import { clientMessages, type ClientCatalog } from './client-messages'
import type { Locale } from './locales'

// Asks for the chunk from the page's HTML, so hydration does not wait for a second round trip.
const preloads: Record<Locale, React.ComponentType> = {
  en: dynamic(() => import('./client-catalog/en')),
  pl: dynamic(() => import('./client-catalog/pl'))
}

/**
 * Gives client components their messages from a cached chunk instead of from every page. The locale, time zone and
 * formats come from the provider above. A new language replaces the old one only once its chunk is here.
 */
export const ClientMessagesProvider = ({ catalog, children }: PropsWithChildren<{ catalog: ClientCatalog }>) => {
  const locale: Locale = useLocale()
  const messages = use(clientMessages(catalog))
  const Preload = preloads[locale]
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={messages}
    >
      <Suspense fallback={null}>
        <Preload key={locale} />
      </Suspense>
      {children}
    </NextIntlClientProvider>
  )
}
