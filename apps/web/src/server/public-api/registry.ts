import 'server-only'
import { applicationOperations } from './applications'
import { deviceOperations } from './devices'
import { directoryOperations } from './directory'
import { integrationOperations } from './integrations'
import { platformOperations } from './platform'
import { workflowOperations } from './workflows'

export const publicOperations = [
  ...applicationOperations,
  ...deviceOperations,
  ...workflowOperations,
  ...integrationOperations,
  ...directoryOperations,
  ...platformOperations
]
