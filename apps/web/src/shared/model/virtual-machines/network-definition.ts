/** What the Add network form collects. Text fields hold what the admin typed. */
export type NetworkDraft = {
  name: string
  forward: 'nat' | 'isolated'
  bridge: string
  address: string
  prefix: string
  dhcpStart: string
  dhcpEnd: string
  autostart: boolean
  start: boolean
}

export type NetworkDraftField = 'name' | 'bridge' | 'address' | 'prefix' | 'dhcp'

/** A problem with one field, by reason, so the form words it in the admin's language. */
export type NetworkDraftProblem = { field: NetworkDraftField; reason: 'required' | 'invalid' | 'taken' | 'outside' }

const namePattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/
/** Linux interface names stop at 15 characters. */
const bridgePattern = /^[A-Za-z][A-Za-z0-9._-]{0,14}$/

export const emptyNetworkDraft: NetworkDraft = {
  name: '',
  forward: 'nat',
  bridge: '',
  address: '',
  prefix: '24',
  dhcpStart: '',
  dhcpEnd: '',
  autostart: true,
  start: true
}

/** The 32-bit value of a dotted IPv4 address, or null when the text is not one. */
export const ipv4ToNumber = (text: string): number | null => {
  const parts = text.split('.')
  if (parts.length !== 4) return null
  let value = 0
  for (const part of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(part) || Number(part) > 255) return null
    value = value * 256 + Number(part)
  }
  return value
}

const maskOf = (prefix: number) => (prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0)

/**
 * The problems of a draft, one per field, mirroring what the orchestrator checks: a safe name that is not taken on
 * the host, a host address inside its subnet, and a DHCP range that is ordered, inside the subnet and clear of the
 * network's own address.
 */
export const networkDraftProblems = (draft: NetworkDraft, takenNames: ReadonlySet<string>): NetworkDraftProblem[] => {
  const problems: NetworkDraftProblem[] = []
  const name = draft.name.trim()
  if (name === '') problems.push({ field: 'name', reason: 'required' })
  else if (!namePattern.test(name)) problems.push({ field: 'name', reason: 'invalid' })
  else if (takenNames.has(name)) problems.push({ field: 'name', reason: 'taken' })

  const bridge = draft.bridge.trim()
  if (bridge !== '' && !bridgePattern.test(bridge)) problems.push({ field: 'bridge', reason: 'invalid' })

  const prefix = Number(draft.prefix)
  const prefixValid = draft.prefix.trim() !== '' && Number.isInteger(prefix) && prefix >= 8 && prefix <= 30
  if (!prefixValid) problems.push({ field: 'prefix', reason: 'invalid' })

  const own = ipv4ToNumber(draft.address.trim())
  if (draft.address.trim() === '') problems.push({ field: 'address', reason: 'required' })
  else if (own === null) problems.push({ field: 'address', reason: 'invalid' })

  const start = draft.dhcpStart.trim()
  const end = draft.dhcpEnd.trim()
  if (start !== '' || end !== '') {
    const first = ipv4ToNumber(start)
    const last = ipv4ToNumber(end)
    if (first === null || last === null || first > last) problems.push({ field: 'dhcp', reason: 'invalid' })
    else if (own !== null && prefixValid) {
      const mask = maskOf(prefix)
      const network = (own & mask) >>> 0
      const broadcast = (network | ~mask) >>> 0
      const inside = (value: number) => value > network && value < broadcast
      if (!inside(first) || !inside(last) || (own >= first && own <= last))
        problems.push({ field: 'dhcp', reason: 'outside' })
    }
  }
  if (own !== null && prefixValid) {
    const mask = maskOf(prefix)
    const network = (own & mask) >>> 0
    const broadcast = (network | ~mask) >>> 0
    if (own === network || own === broadcast) problems.push({ field: 'address', reason: 'outside' })
  }
  return problems
}

/** The request body for a draft that has no problems. */
export const networkDraftInput = (draft: NetworkDraft) => {
  const dhcp =
    draft.dhcpStart.trim() !== '' && draft.dhcpEnd.trim() !== ''
      ? { start: draft.dhcpStart.trim(), end: draft.dhcpEnd.trim() }
      : null
  return {
    name: draft.name.trim(),
    forward: draft.forward,
    ...(draft.bridge.trim() !== '' ? { bridge: draft.bridge.trim() } : {}),
    ipv4: { address: draft.address.trim(), prefix: Number(draft.prefix), ...(dhcp ? { dhcp } : {}) },
    autostart: draft.autostart,
    start: draft.start
  }
}
