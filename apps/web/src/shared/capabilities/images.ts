import { IconHammer } from '@tabler/icons-react'
import { pagePath } from '@/shared/navigation/path'
import type { CapabilityPresentation } from './definition'
import type * as capability from '@rebroid/core/capabilities/images'

export const images: CapabilityPresentation<typeof capability.images> = {
  features: {
    'feature.image-builder': {
      name: 'imageBuilder',
      Icon: IconHammer,
      order: 100,
      group: 'platform',
      docs: 'operations#google-play-images',
      destination: { label: 'imageBuilder', href: pagePath('/admin/docker/images/build') },
      backup: { holds: ['imageBuilds'], leavesOut: ['buildFiles'] }
    }
  }
}
