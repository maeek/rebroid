import { machineRoute } from '@/server/http/machine-route'
import { readMachineStats } from '@/server/orchestrator/virtual-machines/reads'

export const GET = machineRoute(readMachineStats)
