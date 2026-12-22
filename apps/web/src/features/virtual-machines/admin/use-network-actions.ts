'use client'

import { useCallback, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import {
  removeVirtualMachineNetworksAction,
  restartVirtualMachineNetworksAction,
  setVirtualMachineNetworkAutostartAction,
  startVirtualMachineNetworksAction,
  stopVirtualMachineNetworksAction
} from '@/server/orchestrator/virtual-machines/actions/network-actions'
import { ActionResultError, isActionFailure } from '@/shared/actions/action-result'
import { bulkFailure, summarizeBulkResults } from '@/shared/actions/bulk-action-results'
import { runBulkItems } from '@/shared/ui/data-grid/run-bulk-action'
import { networkKey } from './network-model'
import type { VirtualMachineNetwork, VirtualMachineNetworkAction } from '@/shared/contracts/virtual-machines'

const requests = {
  start: startVirtualMachineNetworksAction,
  stop: stopVirtualMachineNetworksAction,
  restart: restartVirtualMachineNetworksAction,
  remove: removeVirtualMachineNetworksAction
} as const satisfies Record<VirtualMachineNetworkAction | 'remove', unknown>

/**
 * Runs the network Server Actions, tells the outcome in a toast and re-reads the page so it shows what libvirt now
 * reports. `busy` holds the `host/uuid` keys of the networks with a request running, or `bulk` while several run.
 */
export const useNetworkActions = () => {
  const router = useRouter()
  const failure = useFailureText()
  const t = useTranslations('virtualMachines.admin.networks.action')
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set())

  const track = useCallback(
    async <T>(keys: readonly string[], work: () => Promise<T>, refresh = true) => {
      setBusy(new Set(keys))
      try {
        return await work()
      } finally {
        setBusy(new Set())
        if (refresh) router.refresh()
      }
    },
    [router]
  )

  /** Changes the networks in one request and one toast. Resolves to the networks that were changed. */
  const change = useCallback(
    (networks: readonly VirtualMachineNetwork[], action: keyof typeof requests, refresh?: boolean) =>
      track(
        networks.map(networkKey),
        async () => {
          const results = await runBulkItems<{ hostId: string; uuid: string }, unknown>(
            networks.map(({ hostId, uuid }) => ({ hostId, uuid })),
            requests[action]
          )
          const failures = results.map(bulkFailure)
          if (networks.length !== 1)
            toast(summarizeBulkResults(failure, results, t(`bulkDone.${action}`), t(`bulkFailed.${action}`)))
          else if (failures[0]) failure.toast(t(`failure.${action}`), failures[0].error)
          else toast({ title: t(`done.${action}`, { name: networks[0].name }), variant: 'success' })
          return networks.filter((_, index) => !failures[index])
        },
        refresh
      ),
    [failure, t, track]
  )

  return useMemo(
    () => ({
      busy,
      /** Starts, stops or restarts networks. Resolves to the networks that were changed. */
      run: (networks: readonly VirtualMachineNetwork[], action: VirtualMachineNetworkAction) =>
        change(networks, action),
      /**
       * Deletes stopped networks. Resolves to the networks that were deleted. A caller on a page of one of the
       * networks passes `refresh: false` and leaves the page itself.
       */
      remove: (networks: readonly VirtualMachineNetwork[], { refresh }: { refresh?: boolean } = {}) =>
        change(networks, 'remove', refresh),
      setAutostart: (network: VirtualMachineNetwork, enabled: boolean) =>
        track([networkKey(network)], async () => {
          const result = await setVirtualMachineNetworkAutostartAction(network.hostId, network.uuid, enabled)
          if (isActionFailure(result)) failure.toast(t('failure.autostart'), new ActionResultError(result.error))
          else
            toast({
              title: t(enabled ? 'done.autostartOn' : 'done.autostartOff', { name: network.name }),
              variant: 'success'
            })
        })
    }),
    [busy, change, failure, t, track]
  )
}
