import { Suspense, startTransition, useState } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider, useTranslations } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { clientMessages } from './client-messages'
import { ClientMessagesProvider } from './client-messages-provider'
import { loadMessages } from './load-messages'
import type { Locale } from './locales'

const Page = () => {
  const t = useTranslations('common.actions')
  return (
    <>
      <p>{t('cancel')}</p>
      <input aria-label='draft' />
    </>
  )
}

const App = () => {
  const [locale, setLocale] = useState<Locale>('en')
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={null}
      timeZone='UTC'
    >
      <button onClick={() => startTransition(() => setLocale('pl'))}>switch</button>
      <Suspense fallback='loading'>
        <ClientMessagesProvider catalog={locale}>
          <Page />
        </ClientMessagesProvider>
      </Suspense>
    </NextIntlClientProvider>
  )
}

/** React only continues a tree that suspended inside an `act` it can wait for. */
const untilLoaded = (locale: Locale, change: () => void) =>
  act(async () => {
    change()
    await clientMessages(locale)
  })

describe('ClientMessagesProvider', () => {
  it('loads the messages itself and keeps the page when the language changes', async () => {
    await untilLoaded('en', () => render(<App />))
    expect(screen.getByText(loadMessages('en').common.actions.cancel)).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('draft'), { target: { value: 'kept' } })
    await untilLoaded('pl', () => fireEvent.click(screen.getByText('switch')))

    expect(screen.getByText(loadMessages('pl').common.actions.cancel)).toBeInTheDocument()
    expect(screen.getByLabelText('draft')).toHaveValue('kept')
  })
})
