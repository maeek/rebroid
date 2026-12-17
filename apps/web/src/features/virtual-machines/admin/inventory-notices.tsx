'use client'

import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { HostReadStatusNotices } from '@/shared/ui/machine-state/host-read-status-notices'
import { answeredHosts, failedHostNames, type HostRead } from './inventory-model'
import type { HostReadStatus } from '@/shared/contracts/virtual-machines'

/** A Notice per host whose list is unknown or stale, and one per host that did not answer the read at all. */
export const InventoryNotices = <List extends { host: HostReadStatus }>({
  reads
}: {
  reads: readonly HostRead<List>[]
}) => {
  const t = useTranslations('virtualMachines.admin.inventory')
  const failed = failedHostNames(reads)
  return (
    <>
      <HostReadStatusNotices hosts={answeredHosts(reads)} />
      {failed.length > 0 ? (
        <div className='flex flex-col gap-2'>
          {failed.map(name => (
            <Notice
              key={name}
              tone='warning'
              title={t('readFailed', { name })}
            />
          ))}
        </div>
      ) : null}
    </>
  )
}
