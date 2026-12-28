import { machineRoute } from '@/server/http/machine-route'
import { readMachineTuning } from '@/server/orchestrator/virtual-machines/reads'

export const GET = machineRoute(readMachineTuning)
