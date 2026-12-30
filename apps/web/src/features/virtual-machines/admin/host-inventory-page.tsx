'use client'

import { useState, type ComponentType, type ReactNode } from 'react'
import { IconPlus } from '@tabler/icons-react'
import { useInventoryRefresh } from '@/hooks/use-router-refresh'
import { useStreamedPage } from '@/hooks/use-streamed'
import { PageHeaderActionButton } from '@/shared/ui/actions/page-header-action-button'
import { ActionsWait } from '@/shared/ui/actions-wait'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { VmInventoryPage } from '../grid/vm-inventory-page'
import { InventoryNotices } from './inventory-notices'
import { useHostFilter, type HostFilter } from './use-host-filter'
import type { HostRead } from './inventory-model'
import type { HostReadStatus } from '@/shared/contracts/virtual-machines'
import type { PageRead, Streamed } from '@/shared/model/streamed'
import type { AppPath } from '@/shared/navigation/pages'

type Reads<List extends { host: HostReadStatus }> = readonly HostRead<List>[]

export type HostInventoryPageProps<List extends { host: HostReadStatus }> = {
  /** The lists of the hosts. Without it the page is loading, with what it showed last. */
  source?: Streamed<PageRead<Reads<List>>>
}

const none: readonly never[] = []

/** An administration page that lists what libvirt keeps on every host, such as its networks, and adds to it. */
export const HostInventoryPage = <List extends { host: HostReadStatus }>({
  source,
  page,
  copy,
  grid: Grid,
  addDialog
}: HostInventoryPageProps<List> & {
  page: AppPath
  copy: { description: string; add: string; loadFailureTitle: string }
  grid: ComponentType<{ reads: Reads<List>; hostFilter: HostFilter; loading?: boolean }>
  addDialog: (dialog: {
    open: boolean
    onOpenChange: (open: boolean) => void
    reads: Reads<List>
    /** The host that the list is filtered to, which the dialog starts with. */
    initialHost: string
  }) => ReactNode
}) => {
  const { data, current, outdated, failure } = useStreamedPage(source, page, '')
  const reads: Reads<List> = data ?? none
  const loading = !data && !failure
  const refresh = useInventoryRefresh(data, !current)
  const [adding, setAdding] = useState(false)
  const hostFilter = useHostFilter(reads)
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
          failure={failure}
          title={copy.loadFailureTitle}
        />
      ) : (
        <>
          <InventoryNotices reads={reads} />
          <ActionsWait waiting={outdated}>
            <Grid
              reads={reads}
              hostFilter={hostFilter}
              loading={loading}
            />
          </ActionsWait>
          {addDialog({ open: adding, onOpenChange: setAdding, reads, initialHost: hostFilter.host })}
        </>
      )}
    </VmInventoryPage>
  )
}
