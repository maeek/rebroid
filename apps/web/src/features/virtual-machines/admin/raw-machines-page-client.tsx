'use client'

import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useStreamLive } from '@/shared/model/live/live-events-provider'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { readVirtualMachines } from '@/shared/model/virtual-machines/virtual-machine-cache'
import { HostReadStatusNotices } from '@/shared/ui/machine-state/host-read-status-notices'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { useQueriesRefresh, VmInventoryPage } from '../grid/vm-inventory-page'
import { RawMachinesGrid } from './raw-machines-grid'
import type { VirtualMachineList } from '@/shared/contracts/virtual-machines'
import type { VirtualMachineAccount } from '@/shared/contracts/virtual-machines-admin'

const emptyList: VirtualMachineList = { hosts: [], machines: [] }

const refreshedQueries = [virtualMachineListQueryKey]

/** Administration → Virtual machines → Machines: every libvirt machine on every host, owned or not. */
export const RawMachinesPageClient = ({
  initialList,
  accounts = [],
  loading = false,
  host,
  requestId
}: {
  /** The `?host=` filter the page was opened with. */
  host?: string
  initialList?: VirtualMachineList
  accounts?: readonly VirtualMachineAccount[]
  loading?: boolean
  /** Set when the first read failed; the page shows the failure instead of an empty list. */
  requestId?: string
}) => {
  const t = useTranslations('virtualMachines.admin.machines.page')
  const failed = !loading && !initialList
  const live = useStreamLive()
  // The stream keeps this current; the server's read is what shows before its first snapshot.
  const { data: list = emptyList } = useQuery({
    queryKey: virtualMachineListQueryKey,
    queryFn: readVirtualMachines,
    initialData: initialList,
    enabled: !loading,
    staleTime: live ? Infinity : 60_000,
    refetchOnWindowFocus: false
  })
  const refresh = useQueriesRefresh(refreshedQueries, list)
  return (
    <VmInventoryPage
      page='/admin/virtual-machines/machines'
      description={t('description')}
      refresh={loading ? undefined : refresh}
    >
      {failed ? (
        <PageLoadFailure
          requestId={requestId}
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
            loading={loading}
            initialHost={host}
          />
        </>
      )}
    </VmInventoryPage>
  )
}
