import { expect, it, vi } from 'vitest'
import { verifyPassword } from './password-hashing'

// From the v1.0.0 fixture. The releases up to that one hashed with the `argon2` package.
const releasedHash = '$argon2id$v=19$m=19456,t=2,p=1$VFQR/fScFPT1szUCGTkcFw$/jyhi3pVCm+RTiGHevbbqd6tvSfIq5lxrG8PuTHNzRk'

it('accepts the passwords of earlier releases', async () => {
  await expect(verifyPassword('fixture-password', releasedHash)).resolves.toBe(true)
  await expect(verifyPassword('fixture-passwort', releasedHash)).resolves.toBe(false)
})

it('hashes at the full cost, each time with another salt', async () => {
  // The setup of the tests lowered the cost in the module that is loaded already.
  vi.resetModules()
  const { hashPassword } = await import('./password-hashing')
  const [first, second] = await Promise.all([hashPassword('pässword'), hashPassword('pässword')])
  expect(first).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/)
  expect(first).not.toBe(second)
  await expect(verifyPassword('pässword', first)).resolves.toBe(true)
})

it.each([
  ['nothing', ''],
  ['a cost that Argon2 does not allow', releasedHash.replace('m=19456', 'm=1')],
  ['a hash that is cut short', releasedHash.slice(0, -30)]
])('refuses %s', async (_name, stored) => {
  await expect(verifyPassword('fixture-password', stored)).resolves.toBe(false)
})
