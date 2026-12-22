'use client'

import { useTranslations } from 'next-intl'
import { VmInventoryPage } from '../grid/vm-inventory-page'
import { HostsGrid } from './hosts-grid'

const none = new Map<string, number>()

export const HostsPageLoading = () => {
  const t = useTranslations('virtualMachines.hosts')
  return (
    <VmInventoryPage
      page='/admin/virtual-machines/hosts'
      description={t('description')}
    >
      <HostsGrid
        hosts={[]}
        machineCounts={none}
        loading
        onAdd={() => undefined}
      />
    </VmInventoryPage>
  )
}
