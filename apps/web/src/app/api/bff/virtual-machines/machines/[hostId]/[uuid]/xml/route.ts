import { machineRoute } from '@/server/http/machine-route'
import { readMachineXml } from '@/server/orchestrator/virtual-machines/reads'

export const GET = machineRoute(readMachineXml)
