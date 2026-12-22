import { IconShield, IconWorld, IconWorldShare } from '@tabler/icons-react'
import { defineArea, forAdministrators } from '../area'

export const networkingArea = defineArea({
  group: 'networking',
  Icon: IconWorld,
  access: forAdministrators,
  pages: {
    '/admin/networking/firewall': {
      title: 'firewall',
      nav: true,
      Icon: IconShield,
      feature: 'feature.firewall',
      healthId: 'firewall'
    },
    '/admin/networking/egress-gateways': {
      title: 'egressGateways',
      nav: true,
      Icon: IconWorldShare,
      feature: 'feature.egress-gateways'
    }
  }
})
