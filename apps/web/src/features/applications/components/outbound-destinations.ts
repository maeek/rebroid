import { allowsBroadInternetAccess, normalizeIpv4Cidr } from '@rebroid/core/firewall/policy'
import { asDynamicTranslator } from '@/i18n/dynamic-translator'
import type { useTranslations } from 'next-intl'

/** Translates the destination errors; without it they read in English. */
export type OutboundDestinationTranslator = ReturnType<
  typeof useTranslations<'applications.components.outboundDestinations'>
>

type Values = Record<string, string | number>

const english = {
  broadAccess: () => 'These destinations require internet access permission. Enter narrower IPv4 ranges.',
  invalidLine: (values: Values) => `Line ${values.line} has an invalid IPv4 address or range (${values.entry}).`,
  empty: () => 'Enter an IPv4 address or CIDR range.',
  invalidEntry: (values: Values) => `${values.entry} is not an IPv4 address or CIDR range.`,
  alreadyAllowed: (values: Values) =>
    values.count === 1 ? 'This destination is already allowed.' : 'These destinations are already allowed.'
}

const message = (t: OutboundDestinationTranslator | undefined, id: keyof typeof english, values: Values = {}) =>
  t ? asDynamicTranslator(t)(id, values) : english[id](values)

const ipv4Destination = /^(?:\d{1,3}\.){3}\d{1,3}(?:\/\d{1,2})?$/
const shortLabel = (entry: string) => (entry.length > 40 ? `${entry.slice(0, 40)}…` : entry)
const normalizeDestination = (entry: string) => (ipv4Destination.test(entry) ? normalizeIpv4Cidr(entry) : null)

/** Saved destinations as the editor lists them. */
export const outboundDestinationEntries = (text: string) => text.split(/[\s,]+/).filter(Boolean)

export const parseOutboundDestinations = (text: string, canUseInternet: boolean, t?: OutboundDestinationTranslator) => {
  const destinations = new Set<string>()
  for (const [index, line] of text.split('\n').entries()) {
    for (const entry of line.split(/[\s,]+/).filter(Boolean)) {
      const cidr = normalizeDestination(entry)
      if (!cidr) return { error: message(t, 'invalidLine', { line: index + 1, entry: shortLabel(entry) }) }
      destinations.add(cidr)
    }
  }

  const cidrs = [...destinations]
  if (!canUseInternet && allowsBroadInternetAccess(cidrs)) {
    return { error: message(t, 'broadAccess') }
  }

  return { cidrs }
}

/** Adds typed or pasted destinations to the list, skipping ones it already has. */
export const addOutboundDestinations = (
  current: string[],
  input: string,
  canUseInternet: boolean,
  t?: OutboundDestinationTranslator
) => {
  const entries = outboundDestinationEntries(input)
  if (!entries.length) return { error: message(t, 'empty') }
  const next = [...current]
  for (const entry of entries) {
    const cidr = normalizeDestination(entry)
    if (!cidr) return { error: message(t, 'invalidEntry', { entry: shortLabel(entry) }) }
    if (!next.includes(cidr)) next.push(cidr)
  }
  if (next.length === current.length) return { error: message(t, 'alreadyAllowed', { count: entries.length }) }
  if (!canUseInternet && allowsBroadInternetAccess(next)) return { error: message(t, 'broadAccess') }
  return { destinations: next }
}

/** Checks one line of the text editor, as a single add would. */
export const outboundDestinationError = (entry: string, t?: OutboundDestinationTranslator) =>
  normalizeDestination(entry) ? undefined : message(t, 'invalidEntry', { entry: shortLabel(entry) })

/** Replaces the whole list with checked entries, normalized and deduplicated. */
export const replaceOutboundDestinations = (
  entries: readonly string[],
  canUseInternet: boolean,
  t?: OutboundDestinationTranslator
) => {
  const next: string[] = []
  for (const entry of entries) {
    const cidr = normalizeDestination(entry)
    if (!cidr) return { error: message(t, 'invalidEntry', { entry: shortLabel(entry) }) }
    if (!next.includes(cidr)) next.push(cidr)
  }
  if (!canUseInternet && allowsBroadInternetAccess(next)) return { error: message(t, 'broadAccess') }
  return { destinations: next }
}
