'use client'

import {
  IconAppWindow,
  IconArrowsMaximize,
  IconEdit,
  IconFileExport,
  IconTrash,
  IconUserCheck,
  IconUserMinus,
  IconUserPlus
} from '@tabler/icons-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { getBff } from '@/lib/http/bff'
import { isVirtualMachineHostCurrent, virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { virtualMachineFullPageHref, virtualMachineHref } from '@/shared/model/machines/virtual-machine-links'
import {
  isVirtualMachineInactive,
  virtualMachinePowerActions,
  virtualMachineQuickAction
} from '@/shared/model/machines/virtual-machine-power-actions'
import { virtualMachineAccountsQueryKey, virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { readVirtualMachines } from '@/shared/model/virtual-machines/virtual-machine-cache'
import {
  machineActionGroups,
  type MachineActionOptions,
  type MachineActions
} from '@/shared/ui/machine-actions/machine-action'
import { useMachineDialog } from '@/shared/ui/machine-actions/use-machine-dialog'
import {
  ConfirmVirtualMachineActionDialog,
  needsVirtualMachineConfirmation,
  type ConfirmedVirtualMachineAction
} from '@/shared/ui/virtual-machine-actions/confirm-virtual-machine-action-dialog'
import {
  useVirtualMachineActionLabels,
  virtualMachineActionIcons
} from '@/shared/ui/virtual-machine-actions/virtual-machine-actions'
import { AdoptMachineDialog } from './adopt-machine-dialog'
import { DeleteMachineDialog } from './delete-machine-dialog'
import { useExportMachineDefinition } from './export-machine-definition'
import { MachineDetailsDialog } from './machine-details-dialog'
import { ReleaseMachineDialog } from './release-machine-dialog'
import { useMachineOwnership } from './use-machine-ownership'
import type { VirtualMachineActionRunner } from '@/hooks/use-virtual-machine-action-runner'
import type {
  VirtualMachineActionTarget,
  VirtualMachineLifecycleAction,
  VirtualMachineSummary
} from '@/shared/contracts/virtual-machines'
import type { VirtualMachineAccount } from '@/shared/contracts/virtual-machines-admin'
import type { VirtualMachineAbilities } from '@/shared/permissions/virtual-machines'

type OwnerDialog = 'adopt' | 'transfer' | 'release'
type VirtualMachineDialog = ConfirmedVirtualMachineAction | OwnerDialog | 'details' | 'delete'

type VirtualMachineActionOptions = MachineActionOptions & {
  /** Lists the power actions as disabled while the host is away or the state unknown. The caller says why. */
  showUnavailable?: boolean
}

/** What a machine whose state is not known might offer, for a menu that shows what cannot run now. */
const unknownStateActions: readonly VirtualMachineLifecycleAction[] = ['start', 'shutdown', 'force-off']

const noAccounts: readonly VirtualMachineAccount[] = []
const isOwnerDialog = (dialog: VirtualMachineDialog): dialog is OwnerDialog =>
  dialog === 'adopt' || dialog === 'transfer' || dialog === 'release'

/**
 * What an account can do with a virtual machine: its power, its details, for administrators its owner, and its end.
 * `ask` opens one of the dialogs from elsewhere on a page.
 */
export const useVirtualMachineActions = ({
  runner,
  accounts: given,
  isAdmin = false,
  busy = false,
  onDeleted
}: {
  /** The runner of the page, which knows what each machine is busy with. */
  runner: VirtualMachineActionRunner
  /** The accounts that may own a machine. Without them they are read once an administrator asks for an owner. */
  accounts?: readonly VirtualMachineAccount[]
  /** Administrators adopt machines, change their owner and release them. */
  isAdmin?: boolean
  /** A change of several machines runs. Only Force off may join it. */
  busy?: boolean
  /** The machine is gone. A page about it has to be left. */
  onDeleted?: (machine: VirtualMachineSummary) => void
}): MachineActions<VirtualMachineActionTarget, VirtualMachineAbilities, VirtualMachineActionOptions> & {
  ask: (dialog: VirtualMachineDialog, machine: VirtualMachineSummary) => void
} => {
  const t = useTranslations('virtualMachines')
  const tActions = useTranslations('sharedUi.machineActions')
  const actionLabel = useVirtualMachineActionLabels()
  const failureText = useFailureText()
  const queries = useQueryClient()
  const { shown, open, setOpen, show } = useMachineDialog<VirtualMachineDialog, VirtualMachineSummary>()
  const accountsQuery = {
    queryKey: virtualMachineAccountsQueryKey,
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      getBff<VirtualMachineAccount[]>('/api/bff/virtual-machines/accounts', signal)
  }
  const { data: read } = useQuery({ ...accountsQuery, enabled: false })
  const accounts = given ?? read ?? noAccounts
  const ownership = useMachineOwnership(accounts)
  const exportDefinition = useExportMachineDefinition()
  // The page or the live stream fills it. A machine that turned off while its dialog is open needs no Force off.
  const { data: list } = useQuery({
    queryKey: virtualMachineListQueryKey,
    queryFn: readVirtualMachines,
    enabled: false
  })

  const ask = async (dialog: VirtualMachineDialog, machine: VirtualMachineSummary) => {
    if (isOwnerDialog(dialog) && !given) {
      try {
        await queries.fetchQuery({ ...accountsQuery, staleTime: 60_000 })
      } catch (error) {
        failureText.toast(t('admin.failure.accounts'), error)
        return
      }
    }
    show(dialog, machine)
  }
  const isUnavailable = ({ machine, host }: VirtualMachineActionTarget) =>
    !isVirtualMachineHostCurrent(host) || machine.state === 'unknown'
  const powerOf = (
    target: VirtualMachineActionTarget,
    abilities: VirtualMachineAbilities,
    { showUnavailable = false }: VirtualMachineActionOptions
  ) => {
    const { machine } = target
    if (isUnavailable(target) && !showUnavailable) return []
    if (machine.state === 'unknown') return unknownStateActions
    return virtualMachinePowerActions(machine.state, abilities, { inFlightShutdown: runner.shutdownInFlight(machine) })
  }
  const blocks = (target: VirtualMachineActionTarget, action: VirtualMachineLifecycleAction) =>
    isUnavailable(target) || runner.blocks(target.machine, action) || (busy && action !== 'force-off')
  const run = (machine: VirtualMachineSummary, action: VirtualMachineLifecycleAction) => {
    if (needsVirtualMachineConfirmation(action)) show(action, machine)
    else void runner.run(machine, action)
  }

  return {
    ask: (dialog, machine) => void ask(dialog, machine),
    primaryFor: (target, abilities, options = {}) => {
      const { machine } = target
      const action = virtualMachineQuickAction(powerOf(target, abilities, options))
      if (!action) return null
      return {
        id: action,
        label: actionLabel(action),
        icon: virtualMachineActionIcons[action],
        variant: action === 'shutdown' ? 'secondary' : 'primary',
        pending: runner.pending(machine) === action,
        pendingLabel: actionLabel(action),
        disabled: blocks(target, action),
        onSelect: () => run(machine, action)
      }
    },
    groupsFor: (target, abilities, options = {}) => {
      const { page = false } = options
      const { machine, host } = target
      const { hostId, uuid } = machine
      const current = isVirtualMachineHostCurrent(host)
      const power = powerOf(target, abilities, options)
      const inHeading = page ? virtualMachineQuickAction(power) : undefined
      return machineActionGroups({
        open: page
          ? []
          : [
              { id: 'open', label: tActions('open'), icon: IconAppWindow, href: virtualMachineHref(hostId, uuid) },
              abilities.openConsole &&
                current &&
                !isVirtualMachineInactive(machine.state) && {
                  id: 'openFullPage',
                  label: tActions('openFullPage'),
                  icon: IconArrowsMaximize,
                  href: virtualMachineFullPageHref(hostId, uuid)
                }
            ],
        power: power
          .filter(action => action !== inHeading)
          .map(action => ({
            id: action,
            label: actionLabel(action),
            icon: virtualMachineActionIcons[action],
            disabled: blocks(target, action),
            onSelect: () => run(machine, action)
          })),
        edit: [
          abilities.editDetails && {
            id: 'details',
            label: t('machine.overview.edit'),
            icon: IconEdit,
            onSelect: () => void ask('details', machine)
          },
          isAdmin &&
            machine.ownerUserId === null && {
              id: 'adopt',
              label: t('admin.menu.adopt'),
              icon: IconUserPlus,
              onSelect: () => void ask('adopt', machine)
            },
          isAdmin &&
            machine.ownerUserId !== null && {
              id: 'transfer',
              label: t('admin.menu.changeOwner'),
              icon: IconUserCheck,
              onSelect: () => void ask('transfer', machine)
            },
          isAdmin &&
            machine.ownerUserId !== null && {
              id: 'release',
              label: t('admin.menu.release'),
              icon: IconUserMinus,
              onSelect: () => void ask('release', machine)
            },
          abilities.viewBackendDetails && {
            id: 'export',
            label: t('machine.exportFile.action'),
            icon: IconFileExport,
            disabled: !current,
            onSelect: () => void exportDefinition(machine)
          }
        ],
        danger: [
          abilities.delete && {
            id: 'delete',
            label: t('delete.action'),
            icon: IconTrash,
            disabled: !current,
            onSelect: () => void ask('delete', machine)
          }
        ]
      })
    },
    dialogs: shown && (
      <VirtualMachineDialogs
        key={shown.key}
        dialog={shown.id}
        machine={shown.machine}
        latest={
          list?.machines.find(({ hostId, uuid }) => hostId === shown.machine.hostId && uuid === shown.machine.uuid) ??
          shown.machine
        }
        open={open}
        onOpenChange={setOpen}
        runner={runner}
        accounts={accounts}
        ownership={ownership}
        onDeleted={() => onDeleted?.(shown.machine)}
      />
    )
  }
}

const VirtualMachineDialogs = ({
  dialog,
  machine,
  latest,
  open,
  onOpenChange,
  runner,
  accounts,
  ownership,
  onDeleted
}: {
  dialog: VirtualMachineDialog
  /** The machine as it was when the dialog opened, which a draft is compared with. */
  machine: VirtualMachineSummary
  /** The machine as it is now. */
  latest: VirtualMachineSummary
  open: boolean
  onOpenChange: (open: boolean) => void
  runner: VirtualMachineActionRunner
  accounts: readonly VirtualMachineAccount[]
  ownership: ReturnType<typeof useMachineOwnership>
  onDeleted: () => void
}) => {
  const onClosed = () => onOpenChange(false)
  switch (dialog) {
    case 'details':
      return (
        open && (
          <MachineDetailsDialog
            runner={runner}
            machine={machine}
            onClosed={onClosed}
          />
        )
      )
    case 'adopt':
    case 'transfer':
      return (
        open && (
          <AdoptMachineDialog
            machine={machine}
            mode={dialog}
            accounts={accounts}
            ownership={ownership}
            onClosed={onClosed}
          />
        )
      )
    case 'release':
      return (
        <ReleaseMachineDialog
          machine={open ? machine : null}
          accounts={accounts}
          ownership={ownership}
          onClose={onClosed}
        />
      )
    case 'delete':
      return (
        <DeleteMachineDialog
          machine={latest}
          open={open}
          onOpenChange={onOpenChange}
          onDeleted={onDeleted}
        />
      )
    default:
      return (
        <ConfirmVirtualMachineActionDialog
          action={open ? dialog : null}
          machineName={virtualMachineName(machine)}
          machines={[machine]}
          onOpenChange={onOpenChange}
          onConfirm={action => void runner.run(machine, action)}
        />
      )
  }
}
