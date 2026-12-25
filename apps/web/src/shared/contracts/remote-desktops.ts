import type { RemoteDesktopProtocol } from '@rebroid/core/contracts/remote-desktop-values'

export type {
  CreateRemoteDesktop as CreateRemoteDesktopInput,
  RemoteDesktop,
  RemoteDesktopIdentity,
  RemoteDesktops,
  UpdateRemoteDesktop as UpdateRemoteDesktopInput
} from '@rebroid/core/contracts/remote-desktops'

/** The computer that a remote desktop or a connection leads to. `host` is null for an address that is found. */
export type RemoteDesktopTarget = { protocol: RemoteDesktopProtocol; host: string | null; port: number }

/** Where the browser opens a session. It works once, for a minute. */
export type RemoteDesktopTicket = { url: string; expiresAt: string }
