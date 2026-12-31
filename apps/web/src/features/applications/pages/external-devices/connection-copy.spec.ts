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
  it('sends verification to an administrator when the person cannot enroll', () => {
    const verifying = device({ state: 'awaiting_verification', attemptId: 'attempt' })
    expect(connectionCopy(t, { ...access, device: verifying, canEnroll: false })).toMatchObject({
      title: 'Verify your phone',
      help: 'Someone with the permission Android devices: Add external devices has to verify this connection.'
    })
  })
})
