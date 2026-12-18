'use client'

import { useCallback, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import {
  setVirtualMachineNetworkAutostartAction,
  startVirtualMachineNetworkAction,
  stopVirtualMachineNetworkAction
} from '@/server/orchestrator/virtual-machines/actions/network-actions'
import { ActionResultError, isActionFailure } from '@/shared/actions/action-result'
import { summarizeBulkResults } from '@/shared/actions/bulk-action-results'
import { networkKey } from './network-model'
import type { VirtualMachineNetwork, VirtualMachineNetworkAction } from '@/shared/contracts/virtual-machines'

const powerActions = {
  start: startVirtualMachineNetworkAction,
  stop: stopVirtualMachineNetworkAction
} as const satisfies Record<VirtualMachineNetworkAction, unknown>

type PowerResult = PromiseSettledResult<Awaited<ReturnType<(typeof powerActions)[VirtualMachineNetworkAction]>>>

/** The error a settled action ended with, if any. */
const failureOf = (result: PowerResult) => {
  if (result.status === 'rejected') return result.reason as unknown
  return isActionFailure(result.value) ? new ActionResultError(result.value.error) : null
}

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
    async <T>(keys: readonly string[], work: () => Promise<T>) => {
      setBusy(new Set(keys))
      try {
        return await work()
      } finally {
        setBusy(new Set())
        router.refresh()
      }
    },
    [router]
  )

  return useMemo(
    () => ({
      busy,
      /** Starts or stops one or more networks. Several make one summary toast. */
      run: (networks: readonly VirtualMachineNetwork[], action: VirtualMachineNetworkAction) =>
        track(networks.map(networkKey), async () => {
          const results = await Promise.allSettled(
            networks.map(network => powerActions[action](network.hostId, network.uuid))
          )
          if (networks.length === 1) {
            const [result] = results
            const error = failureOf(result)
            if (error) failure.toast(t(`failure.${action}`), error)
            else toast({ title: t(`done.${action}`, { name: networks[0].name }), variant: 'success' })
            return
          }
          toast(summarizeBulkResults(failure, results, t(`bulkDone.${action}`), t(`bulkFailed.${action}`)))
        }),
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
    [busy, failure, t, track]
  )
}
