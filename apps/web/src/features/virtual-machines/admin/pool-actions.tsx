'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import {
  activateStoragePoolsAction,
  deactivateStoragePoolsAction,
  removeStoragePoolAction,
  setStoragePoolsAutostartAction
} from '@/server/orchestrator/virtual-machines/actions/storage-pool-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { bulkFailure } from '@/shared/actions/bulk-action-results'
import { runBulkItems } from '@/shared/ui/data-grid/run-bulk-action'

/** What the actions need of a pool. */
export type PoolTarget = { hostId: string; uuid: string; name: string; state: string; autostart: boolean }

export type PoolChange = 'activate' | 'deactivate' | 'autostartOn' | 'autostartOff'

/** Whether a change would do anything to the pool. */
export const poolChangeApplies = (pool: Pick<PoolTarget, 'state' | 'autostart'>, change: PoolChange) => {
  if (change === 'activate') return pool.state === 'inactive'
  if (change === 'deactivate') return pool.state !== 'inactive'
  return change === 'autostartOn' ? !pool.autostart : pool.autostart
}

const requestChange = (pools: { hostId: string; poolUuid: string }[], change: PoolChange) => {
  if (change === 'activate') return activateStoragePoolsAction(pools)
  if (change === 'deactivate') return deactivateStoragePoolsAction(pools)
  return setStoragePoolsAutostartAction(pools, change === 'autostartOn')
}

/** Runs changes on pools and reports them. The page is refreshed once the changes ended. */
export const usePoolActions = () => {
  const t = useTranslations('virtualMachines.admin.pools.actions')
  const failureText = useFailureText()
  const router = useRouter()
  const [pending, setPending] = useState(false)

  /** Applies a change to the pools it applies to. Resolves with the pools that were changed. */
  const change = async (pools: readonly PoolTarget[], kind: PoolChange) => {
    const targets = pools.filter(pool => poolChangeApplies(pool, kind))
    if (targets.length === 0 || pending) return []
    setPending(true)
    try {
      const results = await runBulkItems(
        targets.map(pool => ({ hostId: pool.hostId, poolUuid: pool.uuid })),
        part => requestChange(part, kind)
      )
      const changed = targets.filter((_, index) => !bulkFailure(results[index]))
      const failed = results.flatMap(result => bulkFailure(result) ?? [])
      const done = changed.length
      if (failed.length === 0) {
        toast({ title: t(`toasts.${kind}` as 'toasts.activate', { count: done }), variant: 'success' })
      } else if (done === 0 && failed.length === 1) {
        toast({
          title: t(`toasts.${kind}Failed`),
          ...failureText.toastFields(failed[0].error),
          variant: 'danger'
        })
      } else {
        toast({
          title: t('toasts.partial', { done: String(done), failed: String(failed.length) }),
          ...failureText.toastFields(failed[0].error),
          variant: 'danger'
        })
      }
      router.refresh()
      return changed
    } finally {
      setPending(false)
    }
  }

  return { change, pending }
}

/** The typed-name confirmation that removes a pool. */
export const RemovePoolDialog = ({
  pool,
  hostName,
  onClose,
  onRemoved
}: {
  pool: PoolTarget | null
  hostName: string
  onClose: () => void
  onRemoved?: () => void
}) => {
  const t = useTranslations('virtualMachines.admin.pools.remove')
  const failureText = useFailureText()
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const remove = async () => {
    if (!pool || pending) return
    setPending(true)
    setError(null)
    try {
      unwrapActionResult(await removeStoragePoolAction(pool.hostId, pool.uuid))
    } catch (failure) {
      setError(failureText.message(failure, t('failed')))
      setPending(false)
      return
    }
    setPending(false)
    toast({ title: t('removed', { name: pool.name }), variant: 'success' })
    onClose()
    if (onRemoved) onRemoved()
    else router.refresh()
  }

  return (
    <ConfirmMutationDialog
      open={pool !== null}
      title={t('confirmTitle', { name: pool?.name ?? '' })}
      description={t('description', { name: pool?.name ?? '', host: hostName })}
      confirmationText={pool?.name}
      confirmLabel={t('confirm')}
      pendingLabel={t('pending')}
      pending={pending}
      error={error}
      onConfirm={() => void remove()}
      onOpenChange={open => {
        if (open) return
        setError(null)
        onClose()
      }}
    />
  )
}

/** The confirmation before pools are deactivated: their volumes stop being available until they are activated again. */
export const DeactivatePoolsDialog = ({
  pools,
  onDeactivated,
  onClose
}: {
  pools: readonly PoolTarget[] | null
  onDeactivated?: (pools: readonly PoolTarget[]) => void
  onClose: () => void
}) => {
  const t = useTranslations('virtualMachines.admin.pools.deactivate')
  const { change, pending } = usePoolActions()
  const [shown, setShown] = useState<readonly PoolTarget[]>([])
  const open = pools !== null
  const current = pools ?? shown

  return (
    <ConfirmMutationDialog
      open={open}
      tone='warning'
      title={t('title', { count: current.length, name: current[0]?.name ?? '' })}
      description={t('description', { count: current.length })}
      confirmLabel={t('confirm')}
      pendingLabel={t('pending')}
      pending={pending}
      onConfirm={() => {
        setShown(current)
        void change(current, 'deactivate').then(changed => {
          onDeactivated?.(changed)
          onClose()
        })
      }}
      onOpenChange={next => {
        if (!next) onClose()
      }}
    />
  )
}
