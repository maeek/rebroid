'use client'

import { useState } from 'react'
import { IconPlus } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { useInventoryRefresh } from '@/hooks/use-router-refresh'
import { PageHeaderActionButton } from '@/shared/ui/actions/page-header-action-button'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { VmInventoryPage } from '../grid/vm-inventory-page'
import { initialHostFilter, type HostRead } from './inventory-model'
import { InventoryNotices } from './inventory-notices'
import { NetworkAddDialog } from './network-add-dialog'
import { NetworksGrid } from './networks-grid'
import type { VirtualMachineNetworkList } from '@/shared/contracts/virtual-machines'

/** Administration → Virtual machines → Networks: the libvirt networks of every host. */
export const NetworksPageClient = ({
  reads = [],
  host,
  loading = false,
  requestId
}: {
  reads?: readonly HostRead<VirtualMachineNetworkList>[]
  /** The `?host=` filter the page was opened with. */
  host?: string
  loading?: boolean
  /** Set when the hosts could not be read; the page shows the failure instead of an empty list. */
  requestId?: string
}) => {
  const t = useTranslations('virtualMachines.admin.networks.page')
  const failed = !loading && requestId !== undefined
  const refresh = useInventoryRefresh(reads)
  const [adding, setAdding] = useState(false)
  const initialHost = initialHostFilter(reads, host)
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
            label={t('add')}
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
          <NetworksGrid
            key={host ?? 'all'}
            reads={reads}
            initialHost={initialHost}
            loading={loading}
          />
          <NetworkAddDialog
            open={adding}
            hosts={reads}
            initialHost={initialHost}
            onOpenChange={setAdding}
          />
        </>
      )}
    </VmInventoryPage>
  )
}
