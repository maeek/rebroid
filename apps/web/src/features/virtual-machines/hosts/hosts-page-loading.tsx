'use client'

import { useTranslations } from 'next-intl'
import { VmInventoryPage } from '../grid/vm-inventory-page'
import { HostsGrid } from './hosts-grid'

const none = new Map<string, number>()

export const HostsPageLoading = () => {
  const t = useTranslations('virtualMachines.hosts')
  const navigation = useTranslations('shell.navigation')
  return (
    <VmInventoryPage
      section={{ label: navigation('groups.virtualMachines') }}
      title={t('title')}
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
