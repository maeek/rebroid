'use client'

import { useTranslations } from 'next-intl'
import { HostInventoryPage, type HostInventoryPageProps } from './host-inventory-page'
import { NetworkAddDialog } from './network-add-dialog'
import { networksPage } from './network-model'
import { NetworksGrid } from './networks-grid'
import type { VirtualMachineNetworkList } from '@/shared/contracts/virtual-machines'

/** Administration → Virtual machines → Networks: the libvirt networks of every host. */
export const NetworksPageClient = (props: HostInventoryPageProps<VirtualMachineNetworkList>) => {
  const t = useTranslations('virtualMachines.admin.networks.page')
  return (
    <HostInventoryPage
      {...props}
      page={networksPage}
      copy={{
        description: t('description'),
        add: t('add'),
        loadFailureTitle: t('loadFailureTitle'),
        loadFailureDescription: t('loadFailureDescription')
      }}
      grid={NetworksGrid}
      addDialog={({ reads, ...dialog }) => (
        <NetworkAddDialog
          {...dialog}
          hosts={reads}
        />
      )}
    />
  )
}
