'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { Notice } from '@/components/ui/notice'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { removeVolumesAction } from '@/server/orchestrator/virtual-machines/actions/storage-pool-actions'
import { bulkFailure, summarizeBulkResults } from '@/shared/actions/bulk-action-results'
import { runBulkItems } from '@/shared/ui/data-grid/run-bulk-action'

/** The pool a volume lives in, as far as the actions need. */
export type VolumePool = { hostId: string; uuid: string; name: string; path: string | null; state?: string }

/** Machines using a volume, by volume name. */
export type VolumeUsers = Readonly<Record<string, readonly string[]>>

/** The file a volume is on the host, when its pool has a directory. */
const volumePath = (pool: Pick<VolumePool, 'path'>, name: string) =>
  pool.path ? `${pool.path.replace(/\/$/, '')}/${name}` : null

/** Deletes volumes of one pool and reports the outcome. Resolves with the names of those deleted. */
const useVolumeDelete = (pool: VolumePool) => {
  const t = useTranslations('virtualMachines.admin.volumes.delete')
  const failureText = useFailureText()
  const router = useRouter()
  const [pending, setPending] = useState(false)

  const remove = async (names: readonly string[]) => {
    if (names.length === 0 || pending) return []
    setPending(true)
    try {
      const results = await runBulkItems(names, part => removeVolumesAction(pool.hostId, pool.uuid, part))
      const count = names.length
      toast({
        variant: 'success',
        ...summarizeBulkResults(failureText, results, t('done', { count }), t('failed', { count }))
      })
      router.refresh()
      return names.filter((_, index) => !bulkFailure(results[index]))
    } finally {
      setPending(false)
    }
  }

  return { remove, pending }
}

/** Copies a volume's path and says so. */
export const useCopyVolumePath = (pool: Pick<VolumePool, 'path'>) => {
  const t = useTranslations('virtualMachines.admin.volumes.actions')
  return async (name: string) => {
    const path = volumePath(pool, name)
    if (path === null) return
    try {
      await navigator.clipboard.writeText(path)
      toast({ title: t('copied'), variant: 'success' })
    } catch {
      toast({ title: t('copyFailed'), variant: 'danger' })
    }
  }
}

/** The confirmation before volumes and their data are deleted. Names the volumes, and the machines using them. */
export const DeleteVolumesDialog = ({
  pool,
  names,
  users,
  onDeleted,
  onClose
}: {
  pool: VolumePool
  names: readonly string[] | null
  users: VolumeUsers
  onDeleted: (names: readonly string[]) => void
  onClose: () => void
}) => {
  const t = useTranslations('virtualMachines.admin.volumes.delete')
  const { remove, pending } = useVolumeDelete(pool)
  const [shown, setShown] = useState<readonly string[]>([])
  const current = names ?? shown
  const inUse = current.filter(name => (users[name]?.length ?? 0) > 0)

  return (
    <ConfirmMutationDialog
      open={names !== null}
      title={t('title', { count: current.length, name: current[0] ?? '' })}
      description={t('description', { count: current.length, pool: pool.name })}
      confirmLabel={t('confirm')}
      pendingLabel={t('pending')}
      pending={pending}
      onConfirm={() => {
        setShown(current)
        void remove(current).then(deleted => {
          onDeleted(deleted)
          onClose()
        })
      }}
      onOpenChange={next => {
        if (!next) onClose()
      }}
    >
      <div className='grid gap-3'>
        {current.length > 1 ? (
          <ul className='max-h-40 overflow-auto rounded-control border border-surface-border p-2 font-mono text-xs'>
            {current.map(name => (
              <li
                key={name}
                className='truncate'
                title={name}
              >
                {name}
              </li>
            ))}
          </ul>
        ) : null}
        {inUse.length > 0 ? (
          <Notice
            tone='warning'
            title={t('inUseTitle', { count: inUse.length })}
          >
            <ul className='grid gap-0.5 text-sm'>
              {inUse.map(name => (
                <li key={name}>{t('inUseItem', { volume: name, machines: (users[name] ?? []).join(', ') })}</li>
              ))}
            </ul>
          </Notice>
        ) : null}
      </div>
    </ConfirmMutationDialog>
  )
}
