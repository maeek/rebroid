'use client'

import { useState } from 'react'
import {
  IconRefresh,
  IconTerminal2,
  IconToggleLeft,
  IconToggleRight,
  IconTransfer,
  IconTrash
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { pagePath } from '@/shared/navigation/path'
import { machineActionGroups } from '@/shared/ui/machine-actions/machine-action'
import { MachineActionsMenu } from '@/shared/ui/machine-actions/machine-action-menus'
import { DisableHostsDialog } from './disable-hosts-dialog'
import { hostActions, hostIsRetrying, isLocalHost } from './host-model'
import { RemoveHostDialog } from './host-sections'
import { useHostActions } from './use-host-actions'
import type { VirtualMachineHost, VirtualMachineSummary } from '@/shared/contracts/virtual-machines'

const nothingSelected = () => undefined

/** The actions of an agent on its page: the ones its row in the list has. The deployment decides about the local one. */
export const HostHeaderActions = ({
  host,
  virtualMachinesEnabled,
  machines,
  onSwitch
}: {
  host: VirtualMachineHost
  virtualMachinesEnabled: boolean
  /** The machines it runs, which removing it names. Missing while they are not known. */
  machines?: readonly VirtualMachineSummary[]
  /** Begins the move of an SSH host to an agent. */
  onSwitch?: () => void
}) => {
  const t = useTranslations('virtualMachines.hosts')
  const [removing, setRemoving] = useState(false)
  const actions = useHostActions({ selected: [host], deselect: nothingSelected })
  if (isLocalHost(host)) return null
  const disabled = actions.busy
  const groups = machineActionGroups({
    power: [
      hostActions(host, virtualMachinesEnabled).includes('reconnect') &&
        host.enabled && {
          id: 'reconnect',
          label: t(hostIsRetrying(host) ? 'actions.tryNow' : 'actions.reconnect'),
          icon: IconRefresh,
          disabled,
          onSelect: () => void actions.run('reconnect', [host])
        },
      host.enabled
        ? {
            id: 'disable',
            label: t('actions.disable'),
            icon: IconToggleLeft,
            disabled,
            onSelect: () => actions.askDisable([host])
          }
        : {
            id: 'enable',
            label: t('actions.enable'),
            icon: IconToggleRight,
            disabled,
            onSelect: () => void actions.run('enable', [host])
          }
    ],
    edit: [
      host.kind === 'agent' && {
        id: 'enrol',
        label: t('agent.renew'),
        icon: IconTerminal2,
        href: pagePath('/admin/hosts/[hostId]/settings', { hostId: host.id })
      },
      host.kind === 'ssh' &&
        onSwitch && { id: 'switch', label: t('ssh.switch'), icon: IconTransfer, onSelect: onSwitch }
    ],
    danger: [{ id: 'remove', label: t('remove.action'), icon: IconTrash, onSelect: () => setRemoving(true) }]
  })
  return (
    <>
      <MachineActionsMenu
        name={host.name}
        groups={groups}
      />
      <DisableHostsDialog actions={actions} />
      <RemoveHostDialog
        host={host}
        virtualMachinesEnabled={virtualMachinesEnabled}
        machines={machines}
        open={removing}
        onOpenChange={setRemoving}
      />
    </>
  )
}
