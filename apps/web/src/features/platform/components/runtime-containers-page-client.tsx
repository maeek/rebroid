'use client'

import { useMemo } from 'react'
import { IconCloudSearch, IconLoader2 } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { useInventoryRefresh } from '@/hooks/use-router-refresh'
import { useContainerUpdateCheck } from '../hooks/use-container-update-check'
import { RuntimeContainersSection } from './runtime-containers-section'
import { createContainerColumns } from './runtime-containers-table-parts'
import { RuntimeInventoryLoadingSection } from './runtime-inventory-loading-section'
import { RuntimeInventoryPage } from './runtime-inventory-page'
import type { PlatformContainersGridResult, PlatformContainersGridQuery } from '@/shared/contracts/platform'

const CheckUpdatesButton = ({ checking = false, onCheck }: { checking?: boolean; onCheck?: () => void }) => {
  const t = useTranslations('platform.containers.updates')
  return (
    <Button
      type='button'
      variant='secondary'
      disabled={!onCheck || checking}
      onClick={onCheck}
    >
      {checking ? <IconLoader2 className='size-4 motion-safe:animate-spin' /> : <IconCloudSearch className='size-4' />}
      {t(checking ? 'checking' : 'check')}
    </Button>
  )
}

export const RuntimeContainersPageClient = ({
  grid,
  gridQuery
}: {
  grid: PlatformContainersGridResult
  gridQuery: PlatformContainersGridQuery
}) => {
  const refresh = useInventoryRefresh(grid)
  const { checking, check } = useContainerUpdateCheck(refresh.onRefresh)

  return (
    <RuntimeInventoryPage
      resource='containers'
      refresh={refresh}
      actions={
        <CheckUpdatesButton
          checking={checking}
          onCheck={() => void check()}
        />
      }
    >
      <RuntimeContainersSection
        grid={grid}
        gridQuery={gridQuery}
      />
    </RuntimeInventoryPage>
  )
}

export const RuntimeContainersPageLoading = () => {
  const t = useTranslations('platform')
  const columns = useMemo(() => createContainerColumns(t, { showManaged: false }), [t])
  return (
    <RuntimeInventoryPage
      resource='containers'
      actions={<CheckUpdatesButton />}
    >
      <RuntimeInventoryLoadingSection
        resource='containers'
        columns={columns}
      />
    </RuntimeInventoryPage>
  )
}
