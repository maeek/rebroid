import { createContext, useContext } from 'react'
import type { MachineFilesState } from './files/use-machine-files'
import type { useLiveMachine } from './use-live-machine'
import type { VirtualMachineActionRunner } from '@/hooks/use-virtual-machine-action-runner'
import type { VirtualMachineDetailRead } from '@/shared/contracts/virtual-machines'
import type { VirtualMachineAccount } from '@/shared/contracts/virtual-machines-admin'
import type { useVirtualMachineActions } from '@/shared/machine-actions/virtual-machine/use-virtual-machine-actions'
import type { MachineConnectionAbilities } from '@/shared/permissions/machine-connections'
import type { VirtualMachineAbilities } from '@/shared/permissions/virtual-machines'

/** What the frame shares with everything in it: the live machine and the frame's dialogs and runner. */
export type MachineFrameState = {
  detail: VirtualMachineDetailRead
  machine: ReturnType<typeof useLiveMachine>['machine']
  host: ReturnType<typeof useLiveMachine>['host']
  runner: VirtualMachineActionRunner
  abilities: VirtualMachineAbilities
  connections?: MachineConnectionAbilities
  files: MachineFilesState
  /** Connects the screen of the page over Remote Desktop. Left out where that cannot open. */
  openRemoteDesktop?: () => void
  isAdmin: boolean
  /** The machine is the account's own. */
  mine: boolean
  accounts: readonly VirtualMachineAccount[]
  /** Opens one of the dialogs of the machine's actions. */
  ask: (dialog: Parameters<ReturnType<typeof useVirtualMachineActions>['ask']>[0]) => void
}

export const MachineFrameContext = createContext<MachineFrameState | null>(null)

export const useMachineFrame = () => {
  const state = useContext(MachineFrameContext)
  if (!state) throw new Error('A machine section needs its MachineFrame.')
  return state
}
