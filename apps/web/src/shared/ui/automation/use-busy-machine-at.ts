import { useBusyMachineRefs } from '@/shared/model/workflows/busy-machines'
import { workflowMachineHref } from './workflow-machine'

/** The machine in a run whose page has this address. */
export const useBusyMachineAt = (href: string) => {
  const machines = useBusyMachineRefs()
  return machines.find(machine => workflowMachineHref(machine) === href)
}
