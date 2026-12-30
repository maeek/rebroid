'use client'

import { useState, type ComponentType, type ReactNode } from 'react'
import { IconPlus } from '@tabler/icons-react'
import { useInventoryRefresh } from '@/hooks/use-router-refresh'
import { useStreamedPage } from '@/hooks/use-streamed'
import { PageHeaderActionButton } from '@/shared/ui/actions/page-header-action-button'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { VmInventoryPage } from '../grid/vm-inventory-page'
import { initialHostFilter, type HostRead } from './inventory-model'
import { InventoryNotices } from './inventory-notices'
import type { HostReadStatus } from '@/shared/contracts/virtual-machines'
import type { PageRead, Streamed } from '@/shared/model/streamed'
import type { AppPath } from '@/shared/navigation/pages'

type Reads<List extends { host: HostReadStatus }> = readonly HostRead<List>[]

export type HostInventoryPageProps<List extends { host: HostReadStatus }> = {
  /** The lists of the hosts. Without it the page is loading, with what it showed last. */
  source?: Streamed<PageRead<Reads<List>>>
  /** The `?host=` filter the page was opened with. */
  host?: string
}

const none: readonly never[] = []

/** An administration page that lists what libvirt keeps on every host, such as its networks, and adds to it. */
export const HostInventoryPage = <List extends { host: HostReadStatus }>({
  source,
  host,
  page,
  copy,
  grid: Grid,
  addDialog
}: HostInventoryPageProps<List> & {
  page: AppPath
  copy: { description: string; add: string; loadFailureTitle: string; loadFailureDescription: string }
  grid: ComponentType<{ reads: Reads<List>; initialHost?: string; loading?: boolean; outdated?: boolean }>
  addDialog: (dialog: {
    open: boolean
    onOpenChange: (open: boolean) => void
    reads: Reads<List>
    initialHost: string
  }) => ReactNode
}) => {
  const { data, outdated, failure } = useStreamedPage(source, page, '')
  const reads: Reads<List> = data ?? none
  const loading = !data && !failure
  const refresh = useInventoryRefresh(reads)
  const [adding, setAdding] = useState(false)
  const initialHost = initialHostFilter(reads, host)
  return (
    <VmInventoryPage
      page={page}
      description={copy.description}
      refresh={source ? refresh : undefined}
      actions={
        failure ? undefined : (
          <PageHeaderActionButton
            size='sm'
            icon={IconPlus}
            label={copy.add}
            // It adds to a host that has answered.
            disabled={!source || loading || outdated}
            onClick={() => setAdding(true)}
          />
        )
      }
    >
      {failure ? (
        <PageLoadFailure
          requestId={failure.requestId}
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
            outdated={outdated}
          />
          {addDialog({ open: adding, onOpenChange: setAdding, reads, initialHost })}
        </>
      )}
    </VmInventoryPage>
  )
}
