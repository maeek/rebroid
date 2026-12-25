import { describe, expect, it } from 'vitest'
import { rdpEndClosure, rdpFailureClosure } from './rdp-closure'

const failure = (kind: number, errorCode?: number) => ({
  kind: () => kind,
  backtrace: () => '',
  rdcleanpathDetails: () => (errorCode === undefined ? undefined : { errorCode })
})

describe('rdpFailureClosure', () => {
  it.each([
    ['a wrong password', 1, 'sign_in_refused'],
    ['a failed logon', 2, 'sign_in_refused'],
    ['an account without access', 3, 'sign_in_not_allowed']
  ])('takes the word of the guest for %s, whatever closed the socket', (_name, kind, closure) => {
    expect(rdpFailureClosure(failure(kind), null, true)).toBe(closure)
    expect(rdpFailureClosure(failure(kind), { reason: 'closed' }, true)).toBe(closure)
  })

  it.each([
    ['the answer of the orchestrator', 4],
    ['the connection to the orchestrator', 5]
  ])('connects again after a failure of %s', (_name, kind) => {
    expect(rdpFailureClosure(failure(kind, 0x4001), null, true)).toBe('upstream_failed')
    expect(rdpFailureClosure(failure(kind), { reason: '' }, true)).toBe('upstream_failed')
  })

  it('prefers the reason that the orchestrator closed the socket with', () => {
    expect(rdpFailureClosure(failure(4, 0x4002), { reason: 'workflow' }, true)).toBe('workflow')
    expect(rdpFailureClosure(failure(0), { reason: 'revoked' }, true)).toBe('revoked')
    expect(rdpFailureClosure(undefined, { reason: 'machine_stopped' }, true)).toBe('machine_stopped')
  })

  it('tells a changed certificate from a refused sign-in', () => {
    expect(rdpFailureClosure(failure(0), { reason: 'identity_changed' }, false)).toBe('identity_changed')
    expect(rdpFailureClosure(failure(4, 2), { reason: 'identity_changed' }, false)).toBe('identity_changed')
  })

  it('does not repeat a negotiation that fails', () => {
    expect(rdpFailureClosure(failure(6), null, true)).toBe('protocol_error')
    expect(rdpFailureClosure(failure(4, 2), { reason: 'upstream_failed' }, true)).toBe('protocol_error')
  })

  it('does not repeat a sign-in that the guest hung up on', () => {
    expect(rdpFailureClosure(failure(0), { reason: 'upstream_failed' }, false)).toBe('protocol_error')
    expect(rdpFailureClosure(failure(0), { reason: 'upstream_failed' }, true)).toBe('upstream_failed')
    // The guest was never asked, or the network failed.
    expect(rdpFailureClosure(failure(4, 103), { reason: 'upstream_failed' }, false)).toBe('upstream_failed')
    expect(rdpFailureClosure(failure(0), { reason: '' }, false)).toBe('lost')
  })

  it('tells a dropped network from an error of the player', () => {
    expect(rdpFailureClosure(failure(0), { reason: '' }, true)).toBe('lost')
    expect(rdpFailureClosure(new Error('decode'), { reason: '' }, true)).toBe('lost')
    expect(rdpFailureClosure(failure(0), null, true)).toBe('protocol_error')
  })
})

describe('rdpEndClosure', () => {
  it('says that the guest ended the session, also when its connection closed with it', () => {
    expect(rdpEndClosure(null)).toBe('guest_ended')
    expect(rdpEndClosure({ reason: 'closed' })).toBe('guest_ended')
    expect(rdpEndClosure({ reason: 'upstream_failed' })).toBe('guest_ended')
  })

  it('keeps a reason of the orchestrator', () => {
    expect(rdpEndClosure({ reason: 'idle' })).toBe('idle')
    expect(rdpEndClosure({ reason: 'workflow' })).toBe('workflow')
  })
})
