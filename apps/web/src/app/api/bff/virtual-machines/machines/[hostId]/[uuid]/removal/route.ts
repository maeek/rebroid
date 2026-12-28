import { machineRoute } from '@/server/http/machine-route'
import { readMachineRemovalPlan } from '@/server/orchestrator/virtual-machines/provisioning-reads'

/** The machine's disks, and which of them may be deleted with it. */
export const GET = machineRoute(readMachineRemovalPlan)
