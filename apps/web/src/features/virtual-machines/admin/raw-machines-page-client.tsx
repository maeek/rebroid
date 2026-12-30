'use client'

import { useTranslations } from 'next-intl'
import { useStreamed } from '@/hooks/use-streamed'
import { useStreamedQuery } from '@/hooks/use-streamed-query'
import { useStreamLive } from '@/shared/model/live/live-events-provider'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { readVirtualMachines } from '@/shared/model/virtual-machines/virtual-machine-cache'
import { ActionsWait } from '@/shared/ui/actions-wait'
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
  const { data: accounts } = useStreamed(accountsSource)
  const live = useStreamLive()
  // The stream keeps this current; the server's read is what shows before its first snapshot.
  const {
    data: known,
    outdated,
    failure
  } = useStreamedQuery(source, {
    queryKey: virtualMachineListQueryKey,
    queryFn: readVirtualMachines,
    staleTime: live ? Infinity : 60_000,
    refetchOnWindowFocus: false
  })
  const list = known ?? emptyList
  const refresh = useQueriesRefresh(refreshedQueries, list)
  return (
    <VmInventoryPage
      page='/admin/virtual-machines/machines'
      description={t('description')}
      refresh={outdated ? undefined : refresh}
    >
      {failure ? (
        <PageLoadFailure
          failure={failure}
          title={t('loadFailureTitle')}
        />
      ) : (
        <>
          <HostReadStatusNotices hosts={list.hosts} />
          <ActionsWait waiting={outdated}>
            <RawMachinesGrid
              machines={list.machines}
              hosts={list.hosts}
              accounts={accounts}
              loading={!known}
              initialHost={host}
            />
          </ActionsWait>
        </>
      )}
    </VmInventoryPage>
  )
}
