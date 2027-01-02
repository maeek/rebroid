import { localHostId } from '@rebroid/core/contracts/host-values'
import {
  isRemoteDesktopHost,
  remoteDesktopPorts,
  type RemoteDesktopProtocol
} from '@rebroid/core/contracts/remote-desktop-values'
import { machineColorOf, type MachineColorKey } from '@rebroid/core/machines/colors'
import { displayNameLength } from '@/shared/model/input-limits'
import { isRemoteDesktopProtocol, remoteDesktopProtocolNames } from '@/shared/model/machines/remote-desktop'
import type { RemoteDesktop, RemoteDesktopEndpointInput } from '@/shared/contracts/remote-desktops'
import type { HostReadStatus } from '@/shared/contracts/virtual-machines'
import type { MachineConnection, MachineConnections } from '@rebroid/core/virtual-machines/connections'

/**
 * What the form holds. A port or name of null was not typed, so it follows the protocol or the address, and a host id
 * of null was not chosen.
 */
export type RemoteDesktopDraft = {
  protocol: RemoteDesktopProtocol
  host: string
  port: string | null
  /** The server that connects to the address. One that is linked to a virtual machine has none. */
  hostId: string | null
  name: string | null
  /** Null for the colour of the name's first letter. */
  color: MachineColorKey | null
}
export type RemoteDesktopField = 'host' | 'port' | 'name'

export const newRemoteDesktopDraft: RemoteDesktopDraft = {
  protocol: 'rdp',
  host: '',
  port: null,
  hostId: null,
  name: null,
  color: null
}

/** Beside what a remote desktop needs, for a connection that is linked to a virtual machine. */
export type MachineLink = {
  /** What the machine's host and the stream relay can reach. Undefined until it is read. */
  reach: Pick<MachineConnections, 'typedAddresses' | 'foundAddresses'> | undefined
  hostKind: HostReadStatus['kind'] | undefined
  /** Whether the account may enter an address. */
  mayType: boolean
  /** The connection to change, or null for a new one. */
  connection: MachineConnection | null
}

/** The draft of what is saved. A connection without a host uses the address that is found, which is an empty one here. */
export const draftOf = ({
  protocol,
  host,
  port,
  name,
  connectsFrom,
  color = null
}: Pick<RemoteDesktop, 'protocol' | 'port' | 'name'> & {
  host: string | null
  connectsFrom?: RemoteDesktop['connectsFrom']
  color?: RemoteDesktop['color']
}): RemoteDesktopDraft => {
  const known = isRemoteDesktopProtocol(protocol) ? protocol : 'rdp'
  return {
    protocol: known,
    host: host ?? '',
    port: port === remoteDesktopPorts[known] ? null : String(port),
    hostId: connectsFrom?.hostId ?? null,
    name,
    color: machineColorOf(color)
  }
}

/** What the fields show. A machine has a name already, so its connections are named after their protocol. */
export const draftValues = ({ protocol, host, port, name }: RemoteDesktopDraft, link?: MachineLink) => ({
  protocol,
  host,
  port: port ?? String(remoteDesktopPorts[protocol]),
  name: name ?? (link ? remoteDesktopProtocolNames[protocol] : host.trim().slice(0, displayNameLength.max))
})

type Endpoint = Pick<RemoteDesktopEndpointInput, 'protocol' | 'host' | 'port'>

/** The computer stays the same, so whoever may not choose one can still save the rest. */
const keepsTarget = ({ connection }: MachineLink, { protocol, host, port }: Endpoint) =>
  connection !== null &&
  connection.protocol === protocol &&
  connection.port === port &&
  (connection.host ?? '') === host

/** The machine's own RDP needs no connection: its screen offers it already. */
const isOwnRdp = ({ protocol, host, port }: Endpoint) =>
  protocol === 'rdp' && host === '' && port === remoteDesktopPorts.rdp

const isReachable = ({ reach, mayType }: MachineLink, host: string) =>
  host === '' ? reach?.foundAddresses === 'available' : mayType && reach?.typedAddresses === true

/** What the draft would save, and which fields keep it from that. An empty host is for the address that is found. */
export const readDraft = (
  draft: RemoteDesktopDraft,
  link?: MachineLink
): { input: RemoteDesktopEndpointInput; invalid: RemoteDesktopField[]; ownRdp: boolean } => {
  const values = draftValues(draft, link)
  const input = {
    protocol: values.protocol,
    host: values.host.trim(),
    port: /^\d{1,5}$/.test(values.port) ? Number(values.port) : 0,
    name: values.name.trim(),
    color: draft.color,
    // A connection of a virtual machine says itself where it connects from.
    ...(!link && { hostId: draft.hostId ?? localHostId })
  }
  const kept = link !== undefined && keepsTarget(link, input)
  const ownRdp = link !== undefined && !kept && isOwnRdp(input)
  const isHost = isRemoteDesktopHost(input.host) || (link !== undefined && input.host === '')
  const valid: Record<RemoteDesktopField, boolean> = {
    host: isHost && (!link || kept || isReachable(link, input.host)),
    port: input.port >= 1 && input.port <= 65_535 && !ownRdp,
    name: input.name.length >= displayNameLength.min && input.name.length <= displayNameLength.max
  }
  return { input, invalid: (['host', 'port', 'name'] as const).filter(field => !valid[field]), ownRdp }
}

/** Whether saving forgets the certificate or host key and closes the open connections. */
export const changesEndpoint = (desktop: RemoteDesktop, draft: RemoteDesktopDraft) => {
  const { protocol, host, port, hostId } = readDraft(draft).input
  return (
    protocol !== desktop.protocol ||
    host !== desktop.host ||
    port !== desktop.port ||
    hostId !== desktop.connectsFrom.hostId
  )
}
