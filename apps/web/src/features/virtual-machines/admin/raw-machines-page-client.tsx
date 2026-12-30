'use client'

import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useStreamed } from '@/hooks/use-streamed'
import { useStreamLive } from '@/shared/model/live/live-events-provider'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { readVirtualMachines } from '@/shared/model/virtual-machines/virtual-machine-cache'
import { HostReadStatusNotices } from '@/shared/ui/machine-state/host-read-status-notices'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { useQueriesRefresh, VmInventoryPage } from '../grid/vm-inventory-page'
import { RawMachinesGrid } from './raw-machines-grid'
import type { VirtualMachineList } from '@/shared/contracts/virtual-machines'
import type { VirtualMachineAccount } from '@/shared/contracts/virtual-machines-admin'
import type { PageRead, Streamed } from '@/shared/model/streamed'

const emptyList: VirtualMachineList = { hosts: [], machines: [] }

const refreshedQueries = [virtualMachineListQueryKey]

/** Administration → Virtual machines → Machines: every libvirt machine on every host, owned or not. */
export const RawMachinesPageClient = ({
  source,
  accounts: accountsSource,
  host
}: {
  /** The `?host=` filter the page was opened with. */
  host?: string
  /** Without it the page is loading, with the machines this tab knows. */
  source?: Streamed<PageRead<VirtualMachineList>>
  accounts?: Streamed<readonly VirtualMachineAccount[]>
}) => {
  const t = useTranslations('virtualMachines.admin.machines.page')
  const { data: read } = useStreamed(source)
  const { data: accounts } = useStreamed(accountsSource)
  const failure = read && !read.ok ? read.failure : undefined
  const live = useStreamLive()
  // The stream keeps this current; the server's read is what shows before its first snapshot.
  const { data: known } = useQuery({
    queryKey: virtualMachineListQueryKey,
    queryFn: readVirtualMachines,
    initialData: read?.ok ? read.data : undefined,
    enabled: read?.ok === true,
    staleTime: live ? Infinity : 60_000,
    refetchOnWindowFocus: false
  })
  const list = known ?? emptyList
  const refresh = useQueriesRefresh(refreshedQueries, list)
  return (
    <VmInventoryPage
      page='/admin/virtual-machines/machines'
      description={t('description')}
      refresh={read ? refresh : undefined}
    >
      {failure ? (
        <PageLoadFailure
          requestId={failure.requestId}
          title={t('loadFailureTitle')}
          description={t('loadFailureDescription')}
        />
      ) : (
        <>
          <HostReadStatusNotices hosts={list.hosts} />
          <RawMachinesGrid
            machines={list.machines}
            hosts={list.hosts}
            accounts={accounts}
            loading={!known}
            outdated={!read}
            initialHost={host}
          />
        </>
      )}
    </VmInventoryPage>
  )
}
