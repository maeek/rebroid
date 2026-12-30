'use client'

import { useTranslations } from 'next-intl'
import { AddPoolDialog } from './add-pool-dialog'
import { HostInventoryPage, type HostInventoryPageProps } from './host-inventory-page'
import { storagePoolsPage } from './inventory-model'
import { StoragePoolsGrid } from './pools-grid'
import type { VirtualMachineStoragePoolList } from '@/shared/contracts/virtual-machines'

/** Administration → Virtual machines → Storage: the libvirt storage pools of every host. */
export const StoragePoolsPageClient = (props: HostInventoryPageProps<VirtualMachineStoragePoolList>) => {
  const t = useTranslations('virtualMachines.admin.pools')
  return (
    <HostInventoryPage
      {...props}
      page={storagePoolsPage}
      copy={{
        description: t('page.description'),
        add: t('add.action'),
        loadFailureTitle: t('page.loadFailureTitle'),
        loadFailureDescription: t('page.loadFailureDescription')
      }}
      grid={StoragePoolsGrid}
      addDialog={({ reads, initialHost, ...dialog }) => (
        <AddPoolDialog
          {...dialog}
          hosts={reads
            .filter(read => read.list?.host.available && read.list.host.state === 'connected')
            .map(read => ({ hostId: read.hostId, name: read.name }))}
          defaultHostId={initialHost}
        />
      )}
    />
  )
}
