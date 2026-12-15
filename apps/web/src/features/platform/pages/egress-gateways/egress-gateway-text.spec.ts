import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import { egressStatePresentation, exitLocationText } from './egress-gateway-text'
import type { Locale } from '@/i18n/locales'

const translator = (locale: Locale) =>
  createTranslator({ locale, messages: loadMessages(locale), namespace: 'platformEgressGateways' })

describe('egress gateway text', () => {
  it('words a gateway state in the page language and keeps its tone', () => {
    expect(egressStatePresentation(translator('pl'), 'tunnel-down')).toMatchObject({
      label: 'Tunel nieaktywny',
      tone: 'danger',
      routesTraffic: false
    })
    expect(egressStatePresentation(translator('en'), 'connected').label).toBe('Connected')
  })

  it('names the exit country in the locale and keeps values that are not region codes', () => {
    expect(exitLocationText('185.65.134.7', 'SE', 'en')).toBe('185.65.134.7 · Sweden')
    expect(exitLocationText('185.65.134.7', 'SE', 'pl')).toBe('185.65.134.7 · Szwecja')
    expect(exitLocationText('185.65.134.7', 'Atlantis', 'pl')).toBe('185.65.134.7 · Atlantis')
    expect(exitLocationText('185.65.134.7', null, 'pl')).toBe('185.65.134.7')
    expect(exitLocationText(null, 'SE', 'pl')).toBeNull()
  })
})
