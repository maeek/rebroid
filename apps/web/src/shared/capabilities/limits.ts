import { IconGauge } from '@tabler/icons-react'
import { pagePath } from '@/shared/navigation/path'
import type { CapabilityPresentation } from './definition'
import type * as capability from '@rebroid/core/capabilities/limits'

export const limits: CapabilityPresentation<typeof capability.limits> = {
  features: {
    'feature.resource-quota': {
      name: 'resourceQuota',
      Icon: IconGauge,
      order: 130,
      group: 'platform',
      docs: 'user-guide#accounts-and-security',
      destination: { label: 'users', href: pagePath('/admin/security/users'), whileOff: true }
    }
  }
}
