import { machineRoute } from '@/server/http/machine-route'
import { readMachineCompatibility } from '@/server/orchestrator/virtual-machines/reads'

export const GET = machineRoute(readMachineCompatibility)
