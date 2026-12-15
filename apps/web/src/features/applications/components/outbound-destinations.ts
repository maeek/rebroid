import { allowsBroadInternetAccess, normalizeIpv4Cidr } from '@rebroid/core/firewall/policy'

const ipv4Destination = /^(?:\d{1,3}\.){3}\d{1,3}(?:\/\d{1,2})?$/
const broadAccessError = 'These destinations require internet access permission. Enter narrower IPv4 ranges.'
const shortLabel = (entry: string) => (entry.length > 40 ? `${entry.slice(0, 40)}…` : entry)
const normalizeDestination = (entry: string) => (ipv4Destination.test(entry) ? normalizeIpv4Cidr(entry) : null)

/** Saved destinations as the editor lists them. */
export const outboundDestinationEntries = (text: string) => text.split(/[\s,]+/).filter(Boolean)

export const parseOutboundDestinations = (text: string, canUseInternet: boolean) => {
  const destinations = new Set<string>()
  for (const [index, line] of text.split('\n').entries()) {
    for (const entry of line.split(/[\s,]+/).filter(Boolean)) {
      const cidr = normalizeDestination(entry)
      if (!cidr) return { error: `Line ${index + 1} has an invalid IPv4 address or range (${shortLabel(entry)}).` }
      destinations.add(cidr)
    }
  }

  const cidrs = [...destinations]
  if (!canUseInternet && allowsBroadInternetAccess(cidrs)) {
    return { error: broadAccessError }
  }

  return { cidrs }
}

/** Adds typed or pasted destinations to the list, skipping ones it already has. */
export const addOutboundDestinations = (current: string[], input: string, canUseInternet: boolean) => {
  const entries = outboundDestinationEntries(input)
  if (!entries.length) return { error: 'Enter an IPv4 address or CIDR range.' }
  const next = [...current]
  for (const entry of entries) {
    const cidr = normalizeDestination(entry)
    if (!cidr) return { error: `${shortLabel(entry)} is not an IPv4 address or CIDR range.` }
    if (!next.includes(cidr)) next.push(cidr)
  }
  if (next.length === current.length) {
    return {
      error: entries.length === 1 ? 'This destination is already allowed.' : 'These destinations are already allowed.'
    }
  }
  if (!canUseInternet && allowsBroadInternetAccess(next)) return { error: broadAccessError }
  return { destinations: next }
}

/** Checks one line of the text editor, as a single add would. */
export const outboundDestinationError = (entry: string) =>
  normalizeDestination(entry) ? undefined : `${shortLabel(entry)} is not an IPv4 address or CIDR range.`

/** Replaces the whole list with checked entries, normalized and deduplicated. */
export const replaceOutboundDestinations = (entries: readonly string[], canUseInternet: boolean) => {
  const next: string[] = []
  for (const entry of entries) {
    const cidr = normalizeDestination(entry)
    if (!cidr) return { error: outboundDestinationError(entry) }
    if (!next.includes(cidr)) next.push(cidr)
  }
  if (!canUseInternet && allowsBroadInternetAccess(next)) return { error: broadAccessError }
  return { destinations: next }
}
