import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import { bulkConfirmationText, skippedDeleteTitle } from './egress-gateway-bulk-actions'
import type { Locale } from '@/i18n/locales'
import type { EgressGateway } from '@/shared/contracts/egress-gateways'

const translator = (locale: Locale) =>
  createTranslator({ locale, messages: loadMessages(locale), namespace: 'platformEgressGateways' })

const gateways = (count: number) =>
  Array.from({ length: count }, (_, index) => ({ id: `gw-${index}`, name: `Gateway ${index}` }) as EgressGateway)

describe('bulk gateway confirmation text', () => {
  it('names a single gateway and counts several', () => {
    const t = translator('en')
    expect(bulkConfirmationText(t, { kind: 'delete', gateways: gateways(1), skipped: 0 }).title).toBe(
      'Delete Gateway 0?'
    )
    expect(bulkConfirmationText(t, { kind: 'rebuild', gateways: gateways(3), skipped: 0 }).confirmLabel).toBe(
      'Rebuild gateways'
    )
    expect(skippedDeleteTitle(t, 1)).toBe('1 selected gateway is still used by devices, so it is not deleted')
  })

  it('uses Polish plural forms for the gateway count', () => {
    const t = translator('pl')
    expect(bulkConfirmationText(t, { kind: 'delete', gateways: gateways(2), skipped: 0 }).title).toBe('Usunąć 2 bramy?')
    expect(bulkConfirmationText(t, { kind: 'delete', gateways: gateways(5), skipped: 0 }).title).toBe('Usunąć 5 bram?')
    expect(skippedDeleteTitle(t, 5)).toBe(
      '5 zaznaczonych bram jest nadal używanych przez urządzenia, więc nie zostaną usunięte'
    )
  })
})
