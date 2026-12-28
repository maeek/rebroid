import { machineRoute } from '@/server/http/machine-route'
import { readMachine } from '@/server/orchestrator/virtual-machines/reads'

export const GET = machineRoute(readMachine)
