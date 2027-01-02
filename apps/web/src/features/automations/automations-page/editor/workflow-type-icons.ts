import {
  IconAppWindow,
  IconBrandDocker,
  IconDeviceDesktop,
  IconDeviceMobile,
  IconServerOff,
  type Icon
} from '@tabler/icons-react'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

/** What a workflow runs on, the same where its type is chosen and where it is changed. */
export const workflowTypeIcons: Record<WorkflowMachineType | 'none', Icon> = {
  android: IconDeviceMobile,
  'virtual-machine': IconDeviceDesktop,
  'container-workspace': IconAppWindow,
  docker: IconBrandDocker,
  none: IconServerOff
}
