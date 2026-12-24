import { IconAppWindow } from '@tabler/icons-react'
import type { CapabilityPresentation } from './definition'
import type * as capability from '@rebroid/core/capabilities/container-workspaces'

export const containerWorkspaces: CapabilityPresentation<typeof capability.containerWorkspaces> = {
  features: {
    'feature.container-workspaces': {
      name: 'containerWorkspaces',
      Icon: IconAppWindow,
      order: 95,
      group: 'usage'
    }
  }
}
