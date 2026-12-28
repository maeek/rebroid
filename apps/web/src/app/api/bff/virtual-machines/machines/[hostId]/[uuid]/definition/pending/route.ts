import { machineRoute } from '@/server/http/machine-route'
import { readMachinePendingChanges } from '@/server/orchestrator/virtual-machines/reads'

export const GET = machineRoute(readMachinePendingChanges)
