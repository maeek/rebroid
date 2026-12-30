import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import { connectionCopy } from './connection-copy'
import type { ExternalDevice } from '@/shared/contracts/external-device'

const device = (connection: Partial<ExternalDevice['connection']>, extra: Partial<ExternalDevice> = {}) =>
  ({
    name: 'Lab phone',
    transport: 'tcp',
    remembered: false,
    rememberedUntil: null,
    ...extra,
    connection: { state: 'disconnected', attemptId: null, attachmentId: null, failure: null, ...connection }
  }) as ExternalDevice
const t = createTranslator({
  locale: 'en',
  messages: loadMessages('en'),
  namespace: 'applications.externalDevices.copy',
  timeZone: 'UTC'
})
const access = { canEnroll: true, canOpen: true, ownedByCurrentUser: true, editingEndpoint: false }

describe('connectionCopy', () => {
  it('asks for the current address while the endpoint is being replaced', () => {
    expect(connectionCopy(t, { ...access, device: device({}), editingEndpoint: true }).help).toMatch(
      /current ADB address/
    )
  })

  it('uses the failure reason as the recovery text', () => {
    expect(connectionCopy(t, { ...access, device: device({ failure: 'attempt_expired' }) }).recovery).toBe(
      'The connection expired. Connect again to continue.'
    )
  })

  it('describes a ready USB device and who may open it', () => {
    const ready = device({ state: 'ready', attachmentId: 'attachment' }, { transport: 'usb' })
    expect(connectionCopy(t, { ...access, device: ready })).toMatchObject({
      title: 'Lab phone is connected',
      help: 'Verified over USB.'
    })
    expect(connectionCopy(t, { ...access, device: ready, canOpen: false, ownedByCurrentUser: false }).help).toBe(
      'The device owner can connect and open the viewer.'
    )
  })

  it('sends verification to an administrator when the person cannot enroll', () => {
    const verifying = device({ state: 'awaiting_verification', attemptId: 'attempt' })
    expect(connectionCopy(t, { ...access, device: verifying, canEnroll: false })).toMatchObject({
      title: 'Verify your phone',
      help: 'Someone with the permission Android devices: Add external devices has to verify this connection.'
    })
  })

  it('names the remembered-until date in the active language', () => {
    const remembered = device(
      { state: 'ready', attachmentId: 'attachment' },
      { remembered: true, rememberedUntil: '2027-03-05T12:00:00.000Z' }
    )
    expect(connectionCopy(t, { ...access, device: remembered }).help).toBe(
      'Verified over TCP. Remembered: connecting skips verification until Mar 5, 2027.'
    )
    const pl = createTranslator({
      locale: 'pl',
      messages: loadMessages('pl'),
      namespace: 'applications.externalDevices.copy',
      timeZone: 'UTC'
    })
    expect(connectionCopy(pl, { ...access, device: remembered }).help).toBe(
      'Zweryfikowano przez TCP. Zapamiętane: połączenie pomija weryfikację do 5 mar 2027.'
    )
  })
})
