import { inventoryLabels } from '@/shared/model/applications/inventory-labels'
import { PageBreadcrumbs } from '@/shared/ui/page/page-breadcrumbs'

export const AppResourceBreadcrumbs = ({ appName = 'Application' }: { appName?: string }) => (
  <PageBreadcrumbs items={[{ label: inventoryLabels.managed, href: '/apps' }, { label: appName }]} />
)
