'use client'

import { useMemo, useState } from 'react'
import { IconPlus } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { PageHeaderActionButton } from '@/shared/ui/actions/page-header-action-button'
import { useQueriesRefresh, VmInventoryPage } from '../grid/vm-inventory-page'
import { AddHostDialog } from './add-host-dialog'
import { virtualMachineHostsQueryKey } from './host-model'
import { HostsGrid } from './hosts-grid'
import { useLiveHosts } from './use-live-hosts'
import type { VirtualMachineAgentCommand, VirtualMachineHost } from '@/shared/contracts/virtual-machines'

const refreshedQueries = [virtualMachineHostsQueryKey]

/** The hosts list. While virtual machines are off, it shows the hosts for their Docker alone. */
export const HostsPageClient = ({
  initialHosts,
  agentCommand,
  dockerAgentCommand,
  featureEnabled
}: {
  initialHosts: VirtualMachineHost[]
  /** How to start an agent, without a token. */
  agentCommand: VirtualMachineAgentCommand
  /** The same for one that serves Docker too. Null while Docker is off. */
  dockerAgentCommand: VirtualMachineAgentCommand | null
  /** Whether virtual machines are on. */
  featureEnabled: boolean
}) => {
  const t = useTranslations('virtualMachines.hosts')
  const [adding, setAdding] = useState(false)
  const { hosts, list } = useLiveHosts(initialHosts, featureEnabled)
  const machineCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const status of list?.hosts ?? []) {
      if (status.available) counts.set(status.hostId, 0)
    }
    for (const machine of list?.machines ?? []) {
      if (counts.has(machine.hostId)) counts.set(machine.hostId, (counts.get(machine.hostId) ?? 0) + 1)
    }
    return counts
  }, [list])

  const refresh = useQueriesRefresh(refreshedQueries, hosts)

  return (
    <VmInventoryPage
      page='/admin/hosts'
      description={t('description')}
      refresh={refresh}
      actions={
        <PageHeaderActionButton
          size='sm'
          icon={IconPlus}
          label={t('add')}
          onClick={() => setAdding(true)}
        />
      }
    >
      <HostsGrid
        hosts={hosts}
        machineCounts={machineCounts}
        machines={list?.machines}
        virtualMachinesEnabled={featureEnabled}
        dockerEnabled={dockerAgentCommand !== null}
        onAdd={() => setAdding(true)}
      />
      <AddHostDialog
        open={adding}
        hosts={hosts}
        agentCommand={agentCommand}
        dockerAgentCommand={dockerAgentCommand}
        virtualMachinesEnabled={featureEnabled}
        onOpenChange={setAdding}
      />
    </VmInventoryPage>
  )
}
