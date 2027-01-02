import { pagePath } from '@/shared/navigation/path'
import { resourceIcons } from '@/shared/navigation/resource-icons'
import type { CapabilityPresentation } from './definition'
import type * as capability from '@rebroid/core/capabilities/agents'

export const agents: CapabilityPresentation<typeof capability.agents> = {
  features: {
    'feature.agents': {
      name: 'agents',
      Icon: resourceIcons.host,
      order: 99,
      group: 'usage',
      docs: 'deployment#add-a-host-with-an-agent',
      destination: { label: 'agents', href: pagePath('/admin/hosts') }
    }
  }
}
