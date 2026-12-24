import { IconShield, IconWorldShare } from '@tabler/icons-react'
import { pagePath } from '@/shared/navigation/path'
import type { CapabilityPresentation } from './definition'
import type * as capability from '@rebroid/core/capabilities/networking'

export const networking: CapabilityPresentation<typeof capability.networking> = {
  features: {
    'feature.firewall': {
      name: 'firewall',
      Icon: IconShield,
      order: 110,
      group: 'platform',
      destination: { label: 'firewall', href: pagePath('/admin/networking/firewall') }
    },
    'feature.egress-gateways': {
      name: 'egressGateways',
      Icon: IconWorldShare,
      order: 120,
      group: 'platform',
      destination: { label: 'egressGateways', href: pagePath('/admin/networking/egress-gateways') }
    }
  }
}
