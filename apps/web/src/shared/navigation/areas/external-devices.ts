import { defineArea } from '../area'

export const externalDevicesArea = defineArea({
  feature: 'feature.external-devices',
  pages: {
    '/machines/external/[id]': { title: 'externalDevice' },
    '/machines/external/[id]/connection': { title: 'connection' },
    '/machines/external/[id]/activity': { title: 'activity' },
    '/machines/external/[id]/diagnostics': { title: 'diagnostics' },
    '/machines/external/[id]/workflows': { title: 'workflows' },
    '/machines/external/[id]/ai-agent': { title: 'aiAgent' }
  }
})
