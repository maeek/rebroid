import { IconAppWindow } from '@tabler/icons-react'
import { pagePath } from '@/shared/navigation/path'
import { containerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'
import type { CapabilityPresentation } from './definition'
import type * as capability from '@rebroid/core/capabilities/container-workspaces'

export const containerWorkspaces: CapabilityPresentation<typeof capability.containerWorkspaces, 'container-workspace'> =
  {
    features: {
      'feature.container-workspaces': {
        name: 'containerWorkspaces',
        Icon: IconAppWindow,
        order: 95,
        group: 'usage',
        docs: 'deployment#containers',
        deployment: ['firewall-agent', 'stream-relay'],
        destination: { label: 'workspaces', href: pagePath('/admin/workspaces/templates') },
        backup: {
          holds: ['containerTemplates', 'containers'],
          keys: ['containerEnvironments'],
          leavesOut: ['containerFiles']
        }
      }
    },
    setup: { 'container-workspaces': { Icon: IconAppWindow, messages: 'options.containerWorkspaces' } },
    machineKinds: {
      'container-workspace': {
        feature: 'feature.container-workspaces',
        order: 25,
        newHref: pagePath('/machines/new/container'),
        mayAdd: account => containerWorkspaceAbilities(account.permissions, account.isPlatformAdmin).create
      }
    }
  }
