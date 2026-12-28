import { machineRoute } from '@/server/http/machine-route'
import { readMachineStorage } from '@/server/orchestrator/virtual-machines/reads'

export const GET = machineRoute(readMachineStorage)
