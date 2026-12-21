import type { VirtualMachineNetworkSettings } from '@/shared/contracts/virtual-machines'

export type NetworkSettings = VirtualMachineNetworkSettings
export type NetworkIp = NetworkSettings['ips'][number]
export type NetworkDhcp = NonNullable<NetworkIp['dhcp']>
export type NetworkRate = NonNullable<NetworkSettings['bandwidth']['inbound']>
export type NetworkBandwidth = NetworkSettings['bandwidth']
export type NetworkPortGroup = NetworkSettings['portGroups'][number]

/** How guests reach the world: the choices of the editor, a step above libvirt's forward modes. */
export const networkKinds = ['nat', 'route', 'open', 'isolated', 'bridge', 'direct'] as const
export type NetworkKind = (typeof networkKinds)[number]

/** The macvtap modes of a direct network. `bridge` here is macvtap's bridge mode, not a host bridge. */
export const directModes = ['bridge', 'private', 'vepa', 'passthrough'] as const
export type DirectMode = (typeof directModes)[number]

const isDirectOnly = (mode: NetworkSettings['forward']['mode']) =>
  mode === 'private' || mode === 'vepa' || mode === 'passthrough'

/** The editor's kind of a network: a `bridge` network with host interfaces is a direct (macvtap) one. */
export const networkKindOf = (settings: NetworkSettings): NetworkKind => {
  const { mode, interfaces } = settings.forward
  if (isDirectOnly(mode) || (mode === 'bridge' && interfaces.length > 0)) return 'direct'
  return mode
}

/** Whether a kind gives the network its own subnet, DHCP and DNS on the host. */
export const kindHasAddresses = (kind: NetworkKind) => kind !== 'bridge' && kind !== 'direct'

/** The parts of the settings that only a network with addresses carries. */
type AddressedParts = Pick<NetworkSettings, 'ips' | 'dns' | 'domain'>

const suggestedIpv4 = (): NetworkIp => ({
  family: 'ipv4',
  address: '192.168.100.1',
  prefix: 24,
  dhcp: { ranges: [{ start: '192.168.100.100', end: '192.168.100.254' }], hosts: [] }
})

/**
 * The settings for another kind. Switching to a kind without addresses keeps the addressing in `stash`, so switching
 * back brings it back; a network that never had any gets a suggested IPv4 range.
 */
export const withKind = (
  settings: NetworkSettings,
  kind: NetworkKind,
  directMode: DirectMode,
  stash: AddressedParts | null
): { settings: NetworkSettings; stash: AddressedParts | null } => {
  const addressed = kindHasAddresses(kind)
  const wasAddressed = kindHasAddresses(networkKindOf(settings))
  let next: NetworkSettings = { ...settings, forward: { ...settings.forward } }
  let nextStash = stash
  if (!addressed && wasAddressed) {
    nextStash = { ips: settings.ips, dns: settings.dns, domain: settings.domain }
    next = {
      ...next,
      ips: [],
      dns: { enabled: true, forwarders: [], hosts: [] },
      domain: { name: null, localOnly: false }
    }
  }
  if (addressed && !wasAddressed) {
    next = { ...next, ...(stash ?? { ips: [suggestedIpv4()] }) }
    if (next.ips.length === 0) next.ips = [suggestedIpv4()]
    nextStash = null
  }
  if (kind === 'direct') {
    next.forward = { ...next.forward, mode: directMode, natPorts: null, device: null }
  } else {
    next.forward = {
      ...next.forward,
      mode: kind,
      natPorts: kind === 'nat' ? next.forward.natPorts : null,
      interfaces: [],
      device: kind === 'bridge' || kind === 'isolated' ? null : next.forward.device
    }
  }
  return { settings: next, stash: nextStash }
}

/** An IPv4 address as a 32-bit number; null when the text is not one. */
export const ipv4Value = (text: string): number | null => {
  const parts = text.trim().split('.')
  if (parts.length !== 4) return null
  let value = 0
  for (const part of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(part)) return null
    const octet = Number(part)
    if (octet > 255) return null
    value = value * 256 + octet
  }
  return value
}

export const ipv4Text = (value: number) => [24, 16, 8, 0].map(shift => Math.floor(value / 2 ** shift) % 256).join('.')

/** `address/prefix` as typed in one field. Null when it is not an address with a prefix length. */
export const parseCidr = (text: string): { address: string; prefix: number } | null => {
  const match = /^\s*([0-9a-fA-F:.]+)\s*\/\s*(\d{1,3})\s*$/.exec(text)
  if (!match) return null
  return { address: match[1], prefix: Number(match[2]) }
}

export const cidrOf = (ip: Pick<NetworkIp, 'address' | 'prefix'>) => `${ip.address}/${ip.prefix}`

/** The usable host addresses of an IPv4 subnet, or null when the address or prefix is not usable. */
export const ipv4Subnet = (ip: Pick<NetworkIp, 'address' | 'prefix'>) => {
  const address = ipv4Value(ip.address)
  if (address === null || !Number.isInteger(ip.prefix) || ip.prefix < 8 || ip.prefix > 30) return null
  const size = 2 ** (32 - ip.prefix)
  const network = Math.floor(address / size) * size
  return { network, broadcast: network + size - 1, first: network + 1, last: network + size - 2, address, size }
}

/** How many addresses the DHCP ranges of an IPv4 range hand out, counting only those inside the subnet. */
export const dhcpPoolSize = (ip: NetworkIp) => {
  const subnet = ipv4Subnet(ip)
  if (!subnet || !ip.dhcp) return null
  return ip.dhcp.ranges.reduce((total, range) => {
    const start = ipv4Value(range.start)
    const end = ipv4Value(range.end)
    if (start === null || end === null || end < start) return total
    return total + Math.max(0, Math.min(end, subnet.last) - Math.max(start, subnet.first) + 1)
  }, 0)
}

/** A DHCP range for a subnet: the upper half of its host addresses, after the network's own address. */
export const suggestedRange = (ip: Pick<NetworkIp, 'address' | 'prefix'>) => {
  const subnet = ipv4Subnet(ip)
  if (!subnet) return { start: '', end: '' }
  const start = Math.max(subnet.address + 1, subnet.first + Math.floor((subnet.last - subnet.first) / 2))
  return { start: ipv4Text(Math.min(start, subnet.last)), end: ipv4Text(subnet.last) }
}

/** The first host address of a subnet the network does not use yet, for a new fixed lease. */
export const nextFreeAddress = (ip: NetworkIp) => {
  const subnet = ipv4Subnet(ip)
  if (!subnet) return ''
  const taken = new Set<number>([subnet.address])
  for (const host of ip.dhcp?.hosts ?? []) {
    const value = ipv4Value(host.ip)
    if (value !== null) taken.add(value)
  }
  const inRange = (value: number) =>
    ip.dhcp?.ranges.some(range => {
      const start = ipv4Value(range.start)
      const end = ipv4Value(range.end)
      return start !== null && end !== null && value >= start && value <= end
    }) ?? false
  for (let value = subnet.first; value <= subnet.last; value += 1) {
    if (!taken.has(value) && !inRange(value)) return ipv4Text(value)
  }
  return ''
}

export const emptyIp = (family: NetworkIp['family']): NetworkIp =>
  family === 'ipv4' ? suggestedIpv4() : { family: 'ipv6', address: 'fd00::1', prefix: 64, dhcp: null }

/** A rate typed in a field: empty is no limit. */
export const numberOrNull = (text: string): number | null => {
  if (text.trim() === '') return null
  const value = Number(text)
  return Number.isFinite(value) ? value : Number.NaN
}

const sections = ['forward', 'bridge', 'mtu', 'domain', 'ips', 'dns', 'portGroups', 'bandwidth'] as const

/** How many parts of the settings differ, for the unsaved changes bar. */
export const changedSections = (saved: NetworkSettings, draft: NetworkSettings) =>
  sections.filter(key => JSON.stringify(saved[key]) !== JSON.stringify(draft[key])).length

export type FieldErrors = Record<string, string[] | undefined>

/** The first error code of a field, or of any field below it when `nested` is set. */
export const errorAt = (errors: FieldErrors, path: string, nested = false) => {
  const own = errors[path]?.[0]
  if (own || !nested) return own
  const prefix = `${path}.`
  return Object.entries(errors).find(([key, codes]) => key.startsWith(prefix) && codes?.length)?.[1]?.[0]
}

/** Errors the editor can tell before saving; the server checks everything again. */
export const localErrors = (settings: NetworkSettings, kind: NetworkKind): FieldErrors => {
  const errors: FieldErrors = {}
  const add = (path: string, code: string) => {
    errors[path] = [...(errors[path] ?? []), code]
  }
  if (kind === 'direct' && settings.forward.interfaces.length === 0) add('forward.interfaces', 'required')
  if (kind === 'bridge' && !settings.bridge.name) add('bridge.name', 'required')
  settings.ips.forEach((ip, index) => {
    if (!Number.isInteger(ip.prefix) || (ip.family === 'ipv4' && !ipv4Subnet(ip)))
      add(`ips.${index}.address`, 'invalid')
    ip.dhcp?.ranges.forEach((range, rangeIndex) => {
      if (!range.start.trim()) add(`ips.${index}.dhcp.ranges.${rangeIndex}.start`, 'required')
      if (!range.end.trim()) add(`ips.${index}.dhcp.ranges.${rangeIndex}.end`, 'required')
    })
    ip.dhcp?.hosts.forEach((host, hostIndex) => {
      if (!host.ip.trim()) add(`ips.${index}.dhcp.hosts.${hostIndex}.ip`, 'required')
      if (!host.mac && !host.name) add(`ips.${index}.dhcp.hosts.${hostIndex}.mac`, 'required')
    })
  })
  const rates = [settings.bandwidth.inbound, settings.bandwidth.outbound]
  ;['inbound', 'outbound'].forEach((direction, index) => {
    const rate = rates[index]
    if (rate && (!Number.isInteger(rate.average) || rate.average < 1)) add(`bandwidth.${direction}.average`, 'invalid')
  })
  return errors
}
