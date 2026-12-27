'use client'

import { useState, type ComponentType, type ReactNode } from 'react'
import { IconPlus } from '@tabler/icons-react'
import { useInventoryRefresh } from '@/hooks/use-router-refresh'
import { PageHeaderActionButton } from '@/shared/ui/actions/page-header-action-button'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { VmInventoryPage } from '../grid/vm-inventory-page'
import { initialHostFilter, type HostRead } from './inventory-model'
import { InventoryNotices } from './inventory-notices'
import type { HostReadStatus } from '@/shared/contracts/virtual-machines'
import type { AppPath } from '@/shared/navigation/pages'

type Reads<List extends { host: HostReadStatus }> = readonly HostRead<List>[]

export type HostInventoryPageProps<List extends { host: HostReadStatus }> = {
  reads?: Reads<List>
  /** The `?host=` filter the page was opened with. */
  host?: string
  loading?: boolean
  /** Set when the hosts could not be read; the page shows the failure instead of an empty list. */
  requestId?: string
}

/** An administration page that lists what libvirt keeps on every host, such as its networks, and adds to it. */
export const HostInventoryPage = <List extends { host: HostReadStatus }>({
  reads = [],
  host,
  loading = false,
  requestId,
  page,
  copy,
  grid: Grid,
  addDialog
}: HostInventoryPageProps<List> & {
  page: AppPath
  copy: { description: string; add: string; loadFailureTitle: string; loadFailureDescription: string }
  grid: ComponentType<{ reads: Reads<List>; initialHost?: string; loading?: boolean }>
  addDialog: (dialog: {
    open: boolean
    onOpenChange: (open: boolean) => void
    reads: Reads<List>
    initialHost: string
  }) => ReactNode
}) => {
  const failed = !loading && requestId !== undefined
  const refresh = useInventoryRefresh(reads)
  const [adding, setAdding] = useState(false)
  const initialHost = initialHostFilter(reads, host)
  return (
    <VmInventoryPage
      page={page}
      description={copy.description}
      refresh={loading ? undefined : refresh}
      actions={
        loading || failed ? undefined : (
          <PageHeaderActionButton
            size='sm'
            icon={IconPlus}
            label={copy.add}
            onClick={() => setAdding(true)}
          />
        )
      }
    >
      {failed ? (
        <PageLoadFailure
          requestId={requestId}
          title={copy.loadFailureTitle}
          description={copy.loadFailureDescription}
        />
      ) : (
        <>
          <InventoryNotices reads={reads} />
          <Grid
            key={host ?? 'all'}
            reads={reads}
            initialHost={initialHost}
            loading={loading}
          />
          {addDialog({ open: adding, onOpenChange: setAdding, reads, initialHost })}
        </>
      )}
    </VmInventoryPage>
  )
}
