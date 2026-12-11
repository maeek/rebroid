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
