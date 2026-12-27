'use client'

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useAction } from '@/hooks/use-action'
import { useFailureText } from '@/hooks/use-failure-text'
import {
  reconnectHostsAction,
  setHostsEnabledAction
} from '@/server/orchestrator/virtual-machines/actions/host-actions'
import { runBulkAction } from '@/shared/ui/data-grid/run-bulk-action'
import { hostActionBlock, hostsFor, virtualMachineHostsQueryKey, type HostAction } from './host-model'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

/**
 * Enable, Disable and Reconnect for one or more hosts, one summary toast each. A host an action does not apply to is
 * left out; the answer of each host replaces it in the hosts list. Disable waits for a confirmation the grid asks.
 */
export const useHostActions = ({
  selected,
  deselect
}: {
  selected: readonly VirtualMachineHost[]
  deselect: (ids: ReadonlySet<string>) => void
}) => {
  const t = useTranslations('virtualMachines.hosts.bulk')
  const queryClient = useQueryClient()
  const failureText = useFailureText()
  const work = useAction<ReadonlySet<string>>()
  const [confirming, setConfirming] = useState<VirtualMachineHost[] | null>(null)

  const run = async (action: HostAction, hosts: readonly VirtualMachineHost[]) => {
    const targets = hostsFor(hosts, action)
    if (targets.length === 0) return
    await work.run(
      async () => {
        const { succeededIds } = await runBulkAction(
          failureText,
          targets,
          part => {
            const ids = part.map(host => host.id)
            return action === 'reconnect' ? reconnectHostsAction(ids) : setHostsEnabledAction(ids, action === 'enable')
          },
          { successTitle: t(`${action}.done`), failureTitle: t(`${action}.failed`) },
          result => {
            if ('ok' in result && result.ok) {
              queryClient.setQueryData<VirtualMachineHost[]>(virtualMachineHostsQueryKey, current =>
                current?.map(candidate => (candidate.id === result.data.id ? result.data : candidate))
              )
            }
          }
        )
        deselect(succeededIds)
        void queryClient.invalidateQueries({ queryKey: virtualMachineHostsQueryKey })
      },
      { key: new Set(targets.map(host => host.id)) }
    )
  }

  return {
    busy: work.pending,
    isBusy: (id: string) => work.pendingKey?.has(id) ?? false,
    selected,
    enableable: hostsFor(selected, 'enable'),
    disableable: hostsFor(selected, 'disable'),
    reconnectable: hostsFor(selected, 'reconnect'),
    block: hostActionBlock,
    confirming,
    run,
    askDisable: (hosts: readonly VirtualMachineHost[]) => {
      const targets = hostsFor(hosts, 'disable')
      if (!work.pending && targets.length) setConfirming(targets)
    },
    cancelDisable: () => setConfirming(null),
    confirmDisable: () => {
      const hosts = confirming ?? []
      setConfirming(null)
      void run('disable', hosts)
    }
  }
}
