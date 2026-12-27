import {
  isRemoteDesktopHost,
  remoteDesktopPorts,
  type RemoteDesktopProtocol
} from '@rebroid/core/contracts/remote-desktop-values'
import { machineColorOf, type MachineColorKey } from '@rebroid/core/machines/colors'
import { displayNameLength } from '@/shared/model/input-limits'
import { isRemoteDesktopProtocol } from '@/shared/model/machines/remote-desktop'
import type { RemoteDesktop, RemoteDesktopEndpointInput } from '@/shared/contracts/remote-desktops'

/** What the form holds. A port or name of null was not typed, so it follows the protocol or the address. */
export type RemoteDesktopDraft = {
  protocol: RemoteDesktopProtocol
  host: string
  port: string | null
  name: string | null
  /** Null for the colour of the name's first letter. */
  color: MachineColorKey | null
}
export type RemoteDesktopField = 'host' | 'port' | 'name'

export const newRemoteDesktopDraft: RemoteDesktopDraft = {
  protocol: 'rdp',
  host: '',
  port: null,
  name: null,
  color: null
}

export const draftOf = ({ protocol, host, port, name, color }: RemoteDesktop): RemoteDesktopDraft => {
  const known = isRemoteDesktopProtocol(protocol) ? protocol : 'rdp'
  return {
    protocol: known,
    host,
    port: port === remoteDesktopPorts[known] ? null : String(port),
    name,
    color: machineColorOf(color)
  }
}

/** What the fields show. */
export const draftValues = ({ protocol, host, port, name }: RemoteDesktopDraft) => ({
  protocol,
  host,
  port: port ?? String(remoteDesktopPorts[protocol]),
  name: name ?? host.trim().slice(0, displayNameLength.max)
})

/** What the draft would save, and which fields keep it from that. */
export const readDraft = (
  draft: RemoteDesktopDraft
): { input: RemoteDesktopEndpointInput; invalid: RemoteDesktopField[] } => {
  const values = draftValues(draft)
  const input = {
    protocol: values.protocol,
    host: values.host.trim(),
    port: /^\d{1,5}$/.test(values.port) ? Number(values.port) : 0,
    name: values.name.trim(),
    color: draft.color
  }
  const valid: Record<RemoteDesktopField, boolean> = {
    host: isRemoteDesktopHost(input.host),
    port: input.port >= 1 && input.port <= 65_535,
    name: input.name.length >= displayNameLength.min && input.name.length <= displayNameLength.max
  }
  return { input, invalid: (['host', 'port', 'name'] as const).filter(field => !valid[field]) }
}

/** Whether saving forgets the certificate or host key and closes the open connections. */
export const changesEndpoint = (desktop: RemoteDesktop, draft: RemoteDesktopDraft) => {
  const { protocol, host, port } = readDraft(draft).input
  return protocol !== desktop.protocol || host !== desktop.host || port !== desktop.port
}
