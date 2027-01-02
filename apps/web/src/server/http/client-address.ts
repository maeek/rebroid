import { isIPv6 } from 'node:net'
import 'server-only'

type HeaderRecord = Record<string, string | string[] | undefined>

const unknownClientAddress = 'unknown'

// The reverse proxy appends the connecting address, so the first entry is the original client.
const firstForwardedAddress = (value: string | null | undefined) => value?.split(',')[0]?.trim() || unknownClientAddress

/** Client address for audit records and rate-limit keys, as reported by the reverse proxy. */
export function clientAddressFromHeaders(headers: Headers | HeaderRecord | undefined): string {
  if (!headers) return unknownClientAddress
  if (headers instanceof Headers) return firstForwardedAddress(headers.get('x-forwarded-for'))
  const forwarded = headers['x-forwarded-for']
  return firstForwardedAddress(Array.isArray(forwarded) ? forwarded[0] : forwarded)
}

/** The eight groups of an IPv6 address, without leading zeros. */
const ipv6Groups = (address: string) => {
  const [head, tail] = new URL(`http://[${address}]`).hostname.slice(1, -1).split('::')
  const before = head ? head.split(':') : []
  if (tail === undefined) return before
  const after = tail ? tail.split(':') : []
  return [...before, ...Array<string>(8 - before.length - after.length).fill('0'), ...after]
}

/**
 * What a limit counts as one client. Whoever has one IPv6 address has the whole /64 around it, so that counts as one.
 */
export const clientNetwork = (address: string) => {
  if (!isIPv6(address)) return address
  const groups = ipv6Groups(address.replace(/%.*$/, ''))
  if (groups.slice(0, 6).join(':') === '0:0:0:0:0:ffff')
    return groups
      .slice(6)
      .map(group => Number.parseInt(group, 16))
      .flatMap(value => [value >> 8, value & 0xff])
      .join('.')
  return `${groups.slice(0, 4).join(':')}::/64`
}
