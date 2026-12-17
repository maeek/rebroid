'use client'

import { useTranslations } from 'next-intl'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { initialHostFilter, type HostRead } from './inventory-model'
import { InventoryNotices } from './inventory-notices'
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
  return (
    <StandardPage
      gridToolbar
      className='gap-2'
    >
      <CompactPageHeader
        section={{ label: t('section') }}
        title={t('title')}
        description={t('description')}
      />
      <PageContent>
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
              initialHost={initialHostFilter(reads, host)}
              loading={loading}
            />
          </>
        )}
      </PageContent>
    </StandardPage>
  )
}
