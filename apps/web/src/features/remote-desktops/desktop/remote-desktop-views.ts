import { remoteDesktopViews } from '@/shared/model/machines/remote-desktop'
import type { RemoteDesktop } from '@/shared/contracts/remote-desktops'
import type { RemoteDesktopAbilities } from '@/shared/permissions/remote-desktops'

/** The sections of a remote desktop. Only a session over SSH reaches the files of a computer. */
export const remoteDesktopViewsFor = (
  { protocol }: Pick<RemoteDesktop, 'protocol'>,
  { open }: Pick<RemoteDesktopAbilities, 'open'>
) => remoteDesktopViews.filter(view => view !== 'files' || (open && protocol === 'ssh'))
