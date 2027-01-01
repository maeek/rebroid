import { defineArea } from '../area'
import type { ShellUser } from '@/shared/contracts/shell-user'

const mayAdd = (user: ShellUser) => Boolean(user.permittedKinds?.includes('remote-desktop'))

export const remoteDesktopsArea = defineArea({
  feature: 'feature.remote-desktops',
  pages: {
    '/machines/new/rdp': { title: 'newRdp', access: mayAdd },
    '/machines/new/vnc': { title: 'newVnc', access: mayAdd },
    '/machines/new/ssh': { title: 'newSsh', access: mayAdd },
    '/machines/remote/[id]': { title: 'remoteDesktop' },
    '/machines/remote/[id]/files': { title: 'files' },
    '/machines/remote/[id]/diagnostics': { title: 'diagnostics' },
    '/viewer/remote/[id]': { title: 'remoteDesktop' }
  }
})
