import { describe, expect, it } from 'vitest'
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
const access = { canEnroll: true, canOpen: true, ownedByCurrentUser: true, editingEndpoint: false }

describe('connectionCopy', () => {
  it('asks for the current address while the endpoint is being replaced', () => {
    expect(connectionCopy({ ...access, device: device({}), editingEndpoint: true }).help).toMatch(/current ADB address/)
  })

  it('uses the failure reason as the recovery text', () => {
    expect(connectionCopy({ ...access, device: device({ failure: 'attempt_expired' }) }).recovery).toBe(
      'The connection expired. Connect again to continue.'
    )
  })

  it('describes a ready USB device and who may open it', () => {
    const ready = device({ state: 'ready', attachmentId: 'attachment' }, { transport: 'usb' })
    expect(connectionCopy({ ...access, device: ready })).toMatchObject({
      title: 'Lab phone is connected',
      help: 'Verified over USB.'
    })
    expect(connectionCopy({ ...access, device: ready, canOpen: false, ownedByCurrentUser: false }).help).toBe(
      'The device owner can connect and open the viewer.'
    )
  })

  it('sends verification to an administrator when the person cannot enroll', () => {
    const verifying = device({ state: 'awaiting_verification', attemptId: 'attempt' })
    expect(connectionCopy({ ...access, device: verifying, canEnroll: false })).toMatchObject({
      title: 'Verify your phone',
      help: 'Ask an administrator with Enroll external devices permission to verify this connection.'
    })
  })
})
