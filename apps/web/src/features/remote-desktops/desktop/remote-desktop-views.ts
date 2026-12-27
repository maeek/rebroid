import { remoteDesktopViews } from '@/shared/model/machines/remote-desktop'
import type { RemoteDesktop } from '@/shared/contracts/remote-desktops'
import type { RemoteDesktopAbilities } from '@/shared/permissions/remote-desktops'

/** The sections of a remote desktop. SSH reaches the files of a computer, RDP shares a folder with it, and VNC has neither. */
export const remoteDesktopViewsFor = (
  { protocol }: Pick<RemoteDesktop, 'protocol'>,
  { open }: Pick<RemoteDesktopAbilities, 'open'>
) => remoteDesktopViews.filter(view => view !== 'files' || (open && (protocol === 'ssh' || protocol === 'rdp')))
