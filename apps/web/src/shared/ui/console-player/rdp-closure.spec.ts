import { describe, expect, it } from 'vitest'
import { rdpFailureClosure } from './rdp-closure'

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
