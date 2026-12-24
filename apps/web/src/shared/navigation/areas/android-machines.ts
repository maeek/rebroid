import { defineArea } from '../area'

export const androidMachinesArea = defineArea({
  feature: 'feature.android',
  pages: {
    '/machines/new/android': {
      title: 'androidDevice',
      access: user => Boolean(user.permittedKinds?.includes('android'))
    },
    '/machines/android/[slug]': { title: 'androidDevice' },
    '/machines/android/[slug]/ai-agent': { title: 'aiAgent' },
    '/machines/android/[slug]/workflows': { title: 'workflows' },
    '/machines/android/[slug]/files': { title: 'files' },
    '/machines/android/[slug]/activity': { title: 'activity' },
    '/machines/android/[slug]/diagnostics': { title: 'diagnostics' },
    '/machines/android/[slug]/configuration': { title: 'configuration' },
    '/machines/android/[slug]/network': { title: 'network' },
    '/machines/android/[slug]/profiles': { title: 'profiles' },
    '/viewer/devices/[id]': { title: 'androidDevice' }
  }
})
