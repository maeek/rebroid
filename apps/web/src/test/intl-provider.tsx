import { useMemo, type JSXElementConstructor, type PropsWithChildren, type ReactNode } from 'react'
import { NextIntlClientProvider } from 'next-intl'
import { formats } from '@/i18n/formats'
import { loadMessages } from '@/i18n/load-messages'
import type { Locale } from '@/i18n/locales'

/** The client i18n provider as the app configures it, in UTC so tests do not depend on the machine's zone. */
const TestIntlProvider = ({ locale = 'en', children }: PropsWithChildren<{ locale?: Locale }>) => {
  // Stable across rerenders, as the app's server-provided messages are, so memoized translators stay stable.
  const messages = useMemo(() => loadMessages(locale), [locale])
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={messages}
      timeZone='UTC'
      formats={formats}
    >
      {children}
    </NextIntlClientProvider>
  )
}

/** Wraps an optional caller wrapper in the i18n provider for `locale`. */
export const withIntl = (locale: Locale, Wrapper?: JSXElementConstructor<{ children: ReactNode }>) => {
  const IntlWrapper = ({ children }: PropsWithChildren) => (
    <TestIntlProvider locale={locale}>{Wrapper ? <Wrapper>{children}</Wrapper> : children}</TestIntlProvider>
  )
  return IntlWrapper
}
