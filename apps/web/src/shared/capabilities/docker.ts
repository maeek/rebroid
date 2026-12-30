import { IconBrandDocker } from '@tabler/icons-react'
import { pagePath } from '@/shared/navigation/path'
import type { CapabilityPresentation } from './definition'
import type * as capability from '@rebroid/core/capabilities/docker'

export const docker: CapabilityPresentation<typeof capability.docker> = {
  features: {
    'feature.docker': {
      name: 'docker',
      Icon: IconBrandDocker,
      order: 10,
      group: 'usage',
      docs: 'user-guide#docker-hosts',
      deployment: ['docker-socket'],
      destination: { label: 'docker', href: pagePath('/admin/docker') },
      backup: { holds: ['dockerSchedules'], keys: ['hostAgents'], leavesOut: ['docker'] }
    }
  },
  setup: { docker: { Icon: IconBrandDocker, messages: 'options.docker' } }
}
