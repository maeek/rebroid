import { remoteDesktopProtocols, type RemoteDesktopProtocol } from '@rebroid/core/contracts/remote-desktop-values'

export const isRemoteDesktopProtocol = (protocol: string): protocol is RemoteDesktopProtocol =>
  (remoteDesktopProtocols as readonly string[]).includes(protocol)
