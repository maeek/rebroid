// The generator of the release fixtures runs this file under plain Node, so it imports only Node built-ins.
import { argon2, randomBytes, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const deriveKey = promisify(argon2)

/** What a new hash costs. The setup of the tests lowers it, and nothing else may change it. */
export const passwordHashCost = { memory: 19_456, passes: 2, parallelism: 1 }

/** The usual text form of a hash: the cost, the salt and the key, both in base64 without padding. */
const storedHash =
  /^\$argon2id\$v=19\$m=(\d{1,7}),t=(\d{1,3}),p=(\d{1,3})\$([A-Za-z0-9+/]{11,86})\$([A-Za-z0-9+/]{43})$/
const encode = (value: Buffer) => value.toString('base64').replaceAll('=', '')

export const hashPassword = async (password: string) => {
  const { memory, passes, parallelism } = passwordHashCost
  const salt = randomBytes(16)
  const key = await deriveKey('argon2id', {
    message: password,
    nonce: salt,
    tagLength: 32,
    memory,
    passes,
    parallelism
  })
  return `$argon2id$v=19$m=${memory},t=${passes},p=${parallelism}$${encode(salt)}$${encode(key)}`
}

/** Uses the cost that the hash was made with, so a later change of the cost keeps existing passwords. */
export const verifyPassword = async (password: string, passwordHash: string) => {
  const parts = storedHash.exec(passwordHash)
  if (!parts) return false
  const [, memory, passes, parallelism, salt, key] = parts
  try {
    const actual = await deriveKey('argon2id', {
      message: password,
      nonce: Buffer.from(salt, 'base64'),
      tagLength: 32,
      memory: Number(memory),
      passes: Number(passes),
      parallelism: Number(parallelism)
    })
    return timingSafeEqual(actual, Buffer.from(key, 'base64'))
  } catch {
    return false
  }
}
