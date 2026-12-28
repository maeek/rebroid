import { machineRoute } from '@/server/http/machine-route'
import { readMachineHostDevices } from '@/server/orchestrator/virtual-machines/reads'

export const GET = machineRoute(readMachineHostDevices)
