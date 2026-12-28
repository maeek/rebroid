import { machineRoute } from '@/server/http/machine-route'
import { readMachineConsoleInfo } from '@/server/orchestrator/virtual-machines/reads'

export const GET = machineRoute(readMachineConsoleInfo)
