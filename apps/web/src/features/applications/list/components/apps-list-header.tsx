import { IconPlus } from '@tabler/icons-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import {
  CreateAppActionLabel,
  createAppActionClassName
} from '@/features/applications/components/create-app-action-label'
import { inventoryLabels, unifiedDeviceNavigation } from '@/shared/model/applications/inventory-labels'
import { PageHeader } from '@/shared/ui/page/page-header'

export const AppsListHeader = ({ canCreate = false, loading = false }: { canCreate?: boolean; loading?: boolean }) => {
  let actions = null
  if (loading) {
    actions = (
      <Button
        className={createAppActionClassName}
        disabled
      >
        <IconPlus
          aria-hidden
          className='size-4'
        />{' '}
        <CreateAppActionLabel />
      </Button>
    )
  } else if (canCreate) {
    actions = (
      <Button
        asChild
        className={createAppActionClassName}
      >
        <Link href='/apps/new'>
          <IconPlus
            aria-hidden
            className='size-4'
          />{' '}
          <CreateAppActionLabel />
        </Link>
      </Button>
    )
  }
  return (
    <PageHeader
      section={{ label: unifiedDeviceNavigation ? 'Devices' : inventoryLabels.managed }}
      breadcrumbLabel={inventoryLabels.managed}
      className='max-sm:pt-(--page-header-top-inset)'
      desktopOnlyBreadcrumbRow
      inlineActions
      title={inventoryLabels.managed}
      actions={actions}
    />
  )
}
