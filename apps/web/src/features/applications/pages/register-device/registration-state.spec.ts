import { describe, expect, it } from 'vitest'
import { initialRegistrationState, registrationReducer, registrationTransport } from './registration-state'

describe('registrationReducer', () => {
  it('keeps the last result while allowing an address', () => {
    const checked = { ...initialRegistrationState(false), tcpCheck: 'not_allowed' as const }
    expect(registrationReducer(checked, { type: 'start', pending: 'allow' }).tcpCheck).toBe('not_allowed')
    expect(registrationReducer(checked, { type: 'start', pending: 'check' }).tcpCheck).toBeUndefined()
  })

  it('shows the allowlist notice when registration is refused for the endpoint', () => {
    const state = { ...initialRegistrationState(false), pending: 'register' as const, showPairedSummary: true }
    expect(registrationReducer(state, { type: 'register-not-allowed' })).toMatchObject({
      pending: undefined,
      showPairedSummary: false,
      tcpCheck: 'not_allowed'
    })
  })

  it('submits USB only when enrollment is allowed', () => {
    const usb = registrationReducer(initialRegistrationState(false), { type: 'choose-transport', selection: 'usb' })
    expect(registrationTransport(usb, true)).toBe('usb')
    expect(registrationTransport(usb, false)).toBe('tcp')
  })
})
