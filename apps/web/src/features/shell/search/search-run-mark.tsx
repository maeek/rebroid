import { useBusyMachineAt } from '@/shared/ui/automation/use-busy-machine-at'
import { MachineRunMark } from '@/shared/ui/machine-state/machine-run-mark'

/** Marks a found machine that a run uses. A result knows only the page it opens. */
export const SearchRunMark = ({ href }: { href: string }) => <MachineRunMark machine={useBusyMachineAt(href)} />
