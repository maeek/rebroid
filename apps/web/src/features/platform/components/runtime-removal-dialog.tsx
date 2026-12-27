'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { withHostName } from '@/shared/model/platform/docker-host'
import { useRemoveResourceCopy, type RemovableResource } from './runtime-remove-copy'
import type { useRuntimeRemoval } from '../hooks/use-runtime-removal'
import type { DockerHostsRead, DockerResourceRef } from '@/shared/contracts/platform'

/** Confirms the removal of the Docker resources that `useRuntimeRemoval` holds. */
export const RuntimeRemovalDialog = <T extends DockerResourceRef & { hostName: string }>({
  resource,
  removal: { pendingRemove, setPendingRemove, busyId, confirmRemoval },
  grid,
  nameOf,
  description
}: {
  resource: RemovableResource
  removal: ReturnType<typeof useRuntimeRemoval<T>>
  grid: DockerHostsRead
  nameOf: (item: T) => string
  description: ReactNode
}) => {
  const t = useTranslations('platform')
  const copy = useRemoveResourceCopy()(
    resource,
    pendingRemove?.map(item => withHostName(grid, item, nameOf(item))) ?? []
  )
  return (
    <ConfirmMutationDialog
      open={Boolean(pendingRemove)}
      title={copy.title}
      description={description}
      confirmLabel={copy.confirmLabel}
      pendingLabel={t('inventory.removing')}
      pending={busyId !== null}
      onOpenChange={open => {
        if (!open) setPendingRemove(null)
      }}
      onConfirm={() => void confirmRemoval()}
    />
  )
}
