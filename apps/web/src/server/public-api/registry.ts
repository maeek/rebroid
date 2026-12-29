import 'server-only'
import { applicationOperations } from './applications'
import { containerWorkspaceOperations } from './container-workspaces'
import { deviceOperations } from './devices'
import { directoryOperations } from './directory'
import { integrationOperations } from './integrations'
import { platformOperations } from './platform'
import { virtualMachineOperations } from './virtual-machines'
import { workflowOperations } from './workflows'

export const publicOperations = [
  ...applicationOperations,
  ...deviceOperations,
  ...virtualMachineOperations,
  ...containerWorkspaceOperations,
  ...workflowOperations,
  ...integrationOperations,
  ...directoryOperations,
  ...platformOperations
]
