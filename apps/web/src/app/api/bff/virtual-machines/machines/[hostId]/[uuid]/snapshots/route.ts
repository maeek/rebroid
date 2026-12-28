import { machineRoute } from '@/server/http/machine-route'
import { readMachineSnapshots } from '@/server/orchestrator/virtual-machines/reads'

export const GET = machineRoute(readMachineSnapshots)
