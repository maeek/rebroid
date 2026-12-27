import type { RemoteDesktopProtocol } from '@rebroid/core/contracts/remote-desktop-values'
import type { CreateRemoteDesktop, RemoteDesktopSession } from '@rebroid/core/contracts/remote-desktops'

export type {
  CreateRemoteDesktop as CreateRemoteDesktopInput,
  RemoteDesktop,
  RemoteDesktopIdentity,
  RemoteDesktopOptions,
  RemoteDesktops,
  UpdateRemoteDesktop as UpdateRemoteDesktopInput
} from '@rebroid/core/contracts/remote-desktops'

/** What the form of a remote desktop holds beside the sign-in and the settings. */
export type RemoteDesktopEndpointInput = Pick<CreateRemoteDesktop, 'protocol' | 'host' | 'port' | 'name' | 'color'>

/** The computer that a remote desktop or a connection leads to. `host` is null for an address that is found. */
export type RemoteDesktopTarget = { protocol: RemoteDesktopProtocol; host: string | null; port: number }

/**
 * Where the browser opens a session. It works once, for a minute. `signIn` is the account's own saved one, for RDP
 * only, where the browser signs in to the computer itself.
 */
export type RemoteDesktopTicket = { url: string; expiresAt: string; signIn: RemoteDesktopSession['signIn'] }
