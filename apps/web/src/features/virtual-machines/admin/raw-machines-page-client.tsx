'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useVirtualMachineActionRunner } from '@/hooks/use-virtual-machine-action-runner'
import { virtualMachineHref } from '@/shared/model/machines/virtual-machine-links'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { VirtualMachineEventsProvider } from '@/shared/model/virtual-machines/use-virtual-machine-events'
import { readVirtualMachines } from '@/shared/model/virtual-machines/virtual-machine-cache'
import { HostReadStatusNotices } from '@/shared/ui/machine-state/host-read-status-notices'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { useQueriesRefresh, VmInventoryPage } from '../grid/vm-inventory-page'
import { AdoptMachineDialog, type AdoptDialogMode } from './adopt-machine-dialog'
import { RawMachinesGrid } from './raw-machines-grid'
import { ReleaseMachineDialog } from './release-machine-dialog'
import { useMachineOwnership } from './use-machine-ownership'
import type { VirtualMachineList, VirtualMachineSummary } from '@/shared/contracts/virtual-machines'
import type { VirtualMachineAccount } from '@/shared/contracts/virtual-machines-admin'

const emptyList: VirtualMachineList = { hosts: [], machines: [] }

const refreshedQueries = [virtualMachineListQueryKey]

const Content = ({
  list,
  accounts,
  loading,
  host
}: {
  list: VirtualMachineList
  accounts: readonly VirtualMachineAccount[]
  loading: boolean
  host?: string
}) => {
  const router = useRouter()
  const runner = useVirtualMachineActionRunner()
  const ownership = useMachineOwnership(accounts)
  const [owning, setOwning] = useState<{ machine: VirtualMachineSummary; mode: AdoptDialogMode } | null>(null)
  const [releasing, setReleasing] = useState<VirtualMachineSummary | null>(null)
  return (
    <>
      <HostReadStatusNotices hosts={list.hosts} />
      <RawMachinesGrid
        machines={list.machines}
        hosts={list.hosts}
        accounts={accounts}
        runner={runner}
        loading={loading}
        initialHost={host}
        onOpen={machine => router.push(virtualMachineHref(machine.hostId, machine.uuid))}
        handlers={{
          onAdopt: machine => setOwning({ machine, mode: 'adopt' }),
          onChangeOwner: machine => setOwning({ machine, mode: 'transfer' }),
          onRelease: setReleasing
        }}
      />
      {owning ? (
        <AdoptMachineDialog
          key={`${owning.machine.hostId}/${owning.machine.uuid}/${owning.mode}`}
          machine={owning.machine}
          mode={owning.mode}
          accounts={accounts}
          ownership={ownership}
          onClosed={() => setOwning(null)}
        />
      ) : null}
      <ReleaseMachineDialog
        machine={releasing}
        accounts={accounts}
        ownership={ownership}
        onClose={() => setReleasing(null)}
      />
    </>
  )
}

/** Administration → Virtual machines → Machines: every libvirt machine on every host, owned or not. */
export const RawMachinesPageClient = ({
  initialList,
  accounts = [],
  loading = false,
  live = true,
  host,
  requestId
}: {
  /** The `?host=` filter the page was opened with. */
  host?: string
  initialList?: VirtualMachineList
  accounts?: readonly VirtualMachineAccount[]
  loading?: boolean
  /** Whether the page subscribes to the live stream. Previews turn it off. */
  live?: boolean
  /** Set when the first read failed; the page shows the failure instead of an empty list. */
  requestId?: string
}) => {
  const t = useTranslations('virtualMachines.admin.machines.page')
  const failed = !loading && !initialList
  // The stream keeps this current; the server's read is what shows before its first snapshot.
  const { data: list = emptyList } = useQuery({
    queryKey: virtualMachineListQueryKey,
    queryFn: ({ signal }) => readVirtualMachines(signal),
    initialData: initialList,
    enabled: !loading,
    staleTime: 60_000,
    refetchOnWindowFocus: false
  })
  const refresh = useQueriesRefresh(refreshedQueries, list)
  return (
    <VmInventoryPage
      section={{ label: t('section') }}
      title={t('title')}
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
        <VirtualMachineEventsProvider enabled={live && !loading}>
          <Content
            list={list}
            accounts={accounts}
            loading={loading}
            host={host}
          />
        </VirtualMachineEventsProvider>
      )}
    </VmInventoryPage>
  )
}
