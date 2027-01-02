import 'server-only'
import { applicationOperations } from './applications'
import { containerWorkspaceOperations } from './container-workspaces'
import { deviceOperations } from './devices'
import { directoryOperations } from './directory'
import { dockerOperations } from './docker'
import { hostOperations } from './hosts'
import { integrationOperations } from './integrations'
import { platformOperations } from './platform'
import { remoteDesktopOperations } from './remote-desktops'
import { virtualMachineOperations } from './virtual-machines'
import { workflowOperations } from './workflows'
import { zoneOperations } from './zones'

export const publicOperations = [
  ...applicationOperations,
  ...deviceOperations,
  ...virtualMachineOperations,
  ...containerWorkspaceOperations,
  ...remoteDesktopOperations,
  ...dockerOperations,
  ...hostOperations,
  ...workflowOperations,
  ...integrationOperations,
  ...directoryOperations,
  ...zoneOperations,
  ...platformOperations
]
