import { describe, expect, it } from 'vitest'
import { initialRegistrationState, registrationReducer, registrationTransport } from './registration-state'

describe('registrationReducer', () => {
  it('starts with Wi-Fi pairing only when the person can connect', () => {
    expect(initialRegistrationState(true).selection).toBe('wireless')
    expect(initialRegistrationState(false).selection).toBe('tcp')
  })

  it('clears the reachability result whenever the endpoint changes', () => {
    let state = registrationReducer(initialRegistrationState(false), { type: 'start', pending: 'check' })
    state = registrationReducer(state, { type: 'checked', status: 'refused' })
    expect(state).toMatchObject({ pending: undefined, tcpCheck: 'refused' })
    state = registrationReducer(state, { type: 'edit-endpoint', port: '5556' })
    expect(state).toMatchObject({ port: '5556', tcpCheck: undefined, tcpCheckError: '' })
  })

  it('keeps the last result while allowing an address', () => {
    const checked = { ...initialRegistrationState(false), tcpCheck: 'not_allowed' as const }
    expect(registrationReducer(checked, { type: 'start', pending: 'allow' }).tcpCheck).toBe('not_allowed')
    expect(registrationReducer(checked, { type: 'start', pending: 'check' }).tcpCheck).toBeUndefined()
  })

  it('fills the endpoint from Wi-Fi pairing and summarizes it when the port is known', () => {
    const paired = registrationReducer(initialRegistrationState(true), {
      type: 'paired',
      host: '10.0.0.2',
      port: '41000'
    })
    expect(paired).toMatchObject({
      selection: 'tcp',
      address: '10.0.0.2',
      port: '41000',
      showPairedSummary: true,
      pairingFeedback: 'Paired with 10.0.0.2:41000.'
    })
    const withoutPort = registrationReducer(initialRegistrationState(true), { type: 'paired', host: '10.0.0.2' })
    expect(withoutPort).toMatchObject({ port: '', showPairedSummary: false })
    expect(registrationReducer(paired, { type: 'choose-transport', selection: 'tcp' })).toMatchObject({
      showPairedSummary: false,
      pairingFeedback: ''
    })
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
