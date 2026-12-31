import { isRemoteDesktopProtocol, remoteDesktopViews } from '@/shared/model/machines/remote-desktop'
import type { RemoteDesktop } from '@/shared/contracts/remote-desktops'
import type { RemoteDesktopAbilities } from '@/shared/permissions/remote-desktops'

/**
 * The sections of a remote desktop. SSH reaches the files of a computer, RDP shares a folder with it, and VNC has
 * neither. Diagnostics connect to the computer, so they take what opening it takes.
 */
export const remoteDesktopViewsFor = (
  { protocol }: Pick<RemoteDesktop, 'protocol'>,
  { open }: Pick<RemoteDesktopAbilities, 'open'>
) =>
  remoteDesktopViews.filter(view => {
    if (view === 'overview') return true
    if (view === 'files') return open && (protocol === 'ssh' || protocol === 'rdp')
    return open && isRemoteDesktopProtocol(protocol)
  })
