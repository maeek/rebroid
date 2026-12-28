import { machineRoute } from '@/server/http/machine-route'
import { readMachineDefinition } from '@/server/orchestrator/virtual-machines/reads'

export const GET = machineRoute(readMachineDefinition)
