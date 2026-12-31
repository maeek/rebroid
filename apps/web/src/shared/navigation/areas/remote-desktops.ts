import { defineArea } from '../area'

export const remoteDesktopsArea = defineArea({
  feature: 'feature.remote-desktops',
  pages: {
    '/machines/new/remote': {
      title: 'remoteDesktop',
      access: user => Boolean(user.permittedKinds?.includes('remote-desktop'))
    },
    '/machines/remote/[id]': { title: 'remoteDesktop' },
    '/machines/remote/[id]/files': { title: 'files' },
    '/machines/remote/[id]/diagnostics': { title: 'diagnostics' },
    '/viewer/remote/[id]': { title: 'remoteDesktop' }
  }
})
