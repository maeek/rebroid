import { machineRoute } from '@/server/http/machine-route'
import { readMachineGuestInfo } from '@/server/orchestrator/virtual-machines/reads'

export const GET = machineRoute(readMachineGuestInfo)
