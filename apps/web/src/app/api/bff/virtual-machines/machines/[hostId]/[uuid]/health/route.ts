import { machineRoute } from '@/server/http/machine-route'
import { readMachineHealth } from '@/server/orchestrator/virtual-machines/reads'

export const GET = machineRoute(readMachineHealth)
