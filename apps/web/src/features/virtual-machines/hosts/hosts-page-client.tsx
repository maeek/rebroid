'use client'

import { useEffect, useMemo, useState } from 'react'
import { IconPlus } from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useStreamed } from '@/hooks/use-streamed'
import { PageHeaderActionButton } from '@/shared/ui/actions/page-header-action-button'
import { ActionsWait } from '@/shared/ui/actions-wait'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { useQueryRefresh, VmInventoryPage } from '../grid/vm-inventory-page'
import { AddHostDialog } from './add-host-dialog'
import { virtualMachineHostsQueryKey } from './host-model'
import { HostsGrid } from './hosts-grid'
import { useLiveHosts } from './use-live-hosts'
import type { AgentCommands } from './agent-command'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'
import type { PageRead, Streamed } from '@/shared/model/streamed'

const none: VirtualMachineHost[] = []

/**
 * The hosts list. While virtual machines are off, it shows the hosts for their Docker alone. Without a source it is
 * the page before the server has answered: with the hosts this tab read last, or placeholders for their rows.
 */
export const HostsPageClient = ({
  source,
  commands: commandsSource,
  featureEnabled,
  dockerEnabled,
  localDocker = dockerEnabled,
  dockerTurnedOff = false
}: {
  source?: Streamed<PageRead<VirtualMachineHost[]>>
  /** How to start an agent, without a token. Null when it could not be read, which only leaves the preview out. */
  commands?: Streamed<AgentCommands | null>
  /** Whether virtual machines are on. */
  featureEnabled: boolean
  /** Whether Docker is on, so that a new agent can be given the engine of its host. */
  dockerEnabled: boolean
  /** Whether Rebroid's own server serves Docker too. */
  localDocker?: boolean
  /** Whether Docker has to be turned on before an agent shows its own. */
  dockerTurnedOff?: boolean
}) => {
  const t = useTranslations('virtualMachines.hosts')
  const queryClient = useQueryClient()
  const [adding, setAdding] = useState(false)
  const { data: read } = useStreamed(source)
  const { data: commands } = useStreamed(commandsSource)
  const live = useLiveHosts(read?.ok ? read.data : undefined, featureEnabled)
  const { list } = live
  const hosts = live.hosts ?? none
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

  const refresh = useQueryRefresh(virtualMachineHostsQueryKey)
  const failure = read && !read.ok ? read.failure : undefined
  useEffect(() => {
    if (failure) queryClient.removeQueries({ queryKey: virtualMachineHostsQueryKey })
  }, [failure, queryClient])

  if (failure)
    return (
      <PlatformRouteUnavailable
        page='/admin/hosts'
        description={t('description')}
        failure={failure}
        backAction={null}
      />
    )
  return (
    <VmInventoryPage
      page='/admin/hosts'
      description={t('description')}
      refresh={read ? refresh : undefined}
      actions={
        <PageHeaderActionButton
          size='sm'
          icon={IconPlus}
          label={t('add')}
          // The page that follows has a dialog of its own, so one opened here would close by itself.
          disabled={!source}
          onClick={() => setAdding(true)}
        />
      }
    >
      <ActionsWait waiting={live.outdated}>
        <HostsGrid
          hosts={hosts}
          machineCounts={machineCounts}
          machines={list?.machines}
          virtualMachinesEnabled={featureEnabled}
          dockerEnabled={dockerEnabled}
          localDocker={localDocker}
          loading={!live.hosts}
          onAdd={() => setAdding(true)}
        />
      </ActionsWait>
      <AddHostDialog
        open={adding}
        hosts={hosts}
        commands={commands}
        dockerEnabled={dockerEnabled}
        dockerTurnedOff={dockerTurnedOff}
        virtualMachinesEnabled={featureEnabled}
        onOpenChange={setAdding}
      />
    </VmInventoryPage>
  )
}
