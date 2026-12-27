import { describe, expect, it } from 'vitest'
import { guestChecksSignIn } from './rdp-sign-in-check'

/** What the orchestrator answers: a version, the guest's connection confirm and its certificates. */
const answer = (protocol: number, type = 2) => {
  const confirm = [3, 0, 0, 19, 14, 0xd0, 0, 0, 0x12, 0x34, 0, type, 0, 8, 0, protocol, 0, 0, 0]
  const certificates = [0xa7, 6, 0x30, 4, 4, 2, 1, 2]
  const body = [0xa0, 4, 2, 2, 0x0d, 0x3e, 0xa6, 21, 4, 19, ...confirm, ...certificates]
  return Uint8Array.from([0x30, body.length, ...body]).buffer
}

describe('guestChecksSignIn', () => {
  it.each([
    ['CredSSP', 2, true],
    ['CredSSP with early authorization', 8, true],
    ['TLS alone', 1, false],
    ['its own encryption', 0, false]
  ])('reads that the guest chose %s', (_name, protocol, checks) => {
    expect(guestChecksSignIn(answer(protocol))).toBe(checks)
  })

  it.each([
    ['a refusal', answer(2, 3)],
    ['a message that was cut off', answer(2).slice(0, 24)],
    ['no message of the orchestrator', new Uint8Array(64).buffer],
    ['nothing', new ArrayBuffer(0)],
    ['text', 'ready'],
    ['a message that is not in memory yet', new Blob([answer(2)])]
  ])('takes %s for not checked', (_name, data) => {
    expect(guestChecksSignIn(data)).toBe(false)
  })
})
