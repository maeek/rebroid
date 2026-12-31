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
import { bulkFailure } from '@/shared/actions/bulk-action-results'
import { hostResourceKey } from '@/shared/model/virtual-machines/host-resource-key'
import { runBulkAction, runBulkItems } from '@/shared/ui/data-grid/run-bulk-action'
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
        networks.map(hostResourceKey),
        async () => {
          const send = (part: readonly VirtualMachineNetwork[]) =>
            requests[action](part.map(({ hostId, uuid }) => ({ hostId, uuid })))
          if (networks.length !== 1) {
            const { succeeded } = await runBulkAction<VirtualMachineNetwork, unknown>(failure, networks, send, {
              rowId: hostResourceKey,
              successTitle: t(`bulkDone.${action}`),
              failureTitle: t(`bulkFailed.${action}`)
            })
            return succeeded
          }
          // One network has its name in the message and the full reason of a failure.
          const [result] = await runBulkItems<VirtualMachineNetwork, unknown>(networks, send)
          const failed = bulkFailure(result)
          if (failed) failure.toast(t(`failure.${action}`), failed.error)
          else toast({ title: t(`done.${action}`, { name: networks[0].name }), variant: 'success' })
          return failed ? [] : [...networks]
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
        track([hostResourceKey(network)], async () => {
          const result = await setVirtualMachineNetworkAutostartAction({
            hostId: network.hostId,
            uuid: network.uuid,
            enabled
          })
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
