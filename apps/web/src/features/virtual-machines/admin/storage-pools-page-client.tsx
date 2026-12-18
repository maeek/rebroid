'use client'

import { useState } from 'react'
import { IconPlus } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { useInventoryRefresh } from '@/hooks/use-router-refresh'
import { PageHeaderActionButton } from '@/shared/ui/actions/page-header-action-button'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { VmInventoryPage } from '../grid/vm-inventory-page'
import { AddPoolDialog } from './add-pool-dialog'
import { initialHostFilter, type HostRead } from './inventory-model'
import { InventoryNotices } from './inventory-notices'
import { StoragePoolsGrid } from './pools-grid'
import type { VirtualMachineStoragePoolList } from '@/shared/contracts/virtual-machines'

/** Administration → Virtual machines → Storage pools: the storage pools of every host. */
export const StoragePoolsPageClient = ({
  reads = [],
  host,
  loading = false,
  requestId
}: {
  reads?: readonly HostRead<VirtualMachineStoragePoolList>[]
  /** The `?host=` filter the page was opened with. */
  host?: string
  loading?: boolean
  /** Set when the hosts could not be read; the page shows the failure instead of an empty list. */
  requestId?: string
}) => {
  const t = useTranslations('virtualMachines.admin.pools.page')
  const failed = !loading && requestId !== undefined
  const tAdd = useTranslations('virtualMachines.admin.pools.add')
  const refresh = useInventoryRefresh(reads)
  const [adding, setAdding] = useState(false)
  const hostOptions = reads
    .filter(read => read.list?.host.available && read.list.host.state === 'connected')
    .map(read => ({ hostId: read.hostId, name: read.name }))
  return (
    <VmInventoryPage
      section={{ label: t('section') }}
      title={t('title')}
      description={t('description')}
      refresh={loading ? undefined : refresh}
      actions={
        loading || failed ? undefined : (
          <PageHeaderActionButton
            size='sm'
            icon={IconPlus}
            label={tAdd('action')}
            onClick={() => setAdding(true)}
          />
        )
      }
    >
      {failed ? (
        <PageLoadFailure
          requestId={requestId}
          title={t('loadFailureTitle')}
          description={t('loadFailureDescription')}
        />
      ) : (
        <>
          <InventoryNotices reads={reads} />
          <StoragePoolsGrid
            key={host ?? 'all'}
            reads={reads}
            initialHost={initialHostFilter(reads, host)}
            loading={loading}
          />
          <AddPoolDialog
            open={adding}
            hosts={hostOptions}
            defaultHostId={host}
            onOpenChange={setAdding}
          />
        </>
      )}
    </VmInventoryPage>
  )
}
