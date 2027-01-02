'use client'

import { useState } from 'react'
import { IconPlus } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { useInventoryRefresh } from '@/hooks/use-router-refresh'
import { PageHeaderActionButton } from '@/shared/ui/actions/page-header-action-button'
import { VmInventoryPage } from '../grid/vm-inventory-page'
import { AddZoneDialog } from './add-zone-dialog'
import { useZoneActions } from './use-zone-actions'
import { ZonesGrid } from './zones-grid'
import type { ZoneDirectory } from '@/shared/contracts/zones'

/** The list of zones. Without them it is the page before the server has answered. */
export const ZonesPageClient = ({ directory }: { directory?: ZoneDirectory }) => {
  const t = useTranslations('zones')
  const [adding, setAdding] = useState(false)
  const actions = useZoneActions({ directory })
  const refresh = useInventoryRefresh(directory)
  return (
    <VmInventoryPage
      page='/admin/hosts/zones'
      description={t('description')}
      refresh={directory ? refresh : undefined}
      actions={
        <PageHeaderActionButton
          size='sm'
          icon={IconPlus}
          label={t('add.open')}
          disabled={!directory}
          onClick={() => setAdding(true)}
        />
      }
    >
      <ZonesGrid
        directory={directory}
        actions={actions}
      />
      <AddZoneDialog
        open={adding}
        onOpenChange={setAdding}
      />
      {actions.dialogs}
    </VmInventoryPage>
  )
}
