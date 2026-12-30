'use client'

import { useTranslations } from 'next-intl'
import { pagePath } from '@/shared/navigation/path'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { WorkspaceFrame, type WorkspaceFrameProps } from './workspace-frame'
import { WorkspaceSection } from './workspace-section'
import type { ContainerWorkspaceCatalog, WorkspaceTemplate } from '@/shared/contracts/container-workspaces'
import type { ContainerWorkspaceView } from '@/shared/model/machines/container-workspace'

/** A container's whole page in one piece, for previews and tests: the frame with one section. */
export const WorkspacePage = ({
  view = 'overview',
  catalog,
  templates,
  ...frame
}: Omit<WorkspaceFrameProps, 'children' | 'view' | 'catalog' | 'templates'> & {
  view?: ContainerWorkspaceView
  catalog: ContainerWorkspaceCatalog | null
  templates: readonly WorkspaceTemplate[] | null
}) => (
  <WorkspaceFrame
    {...frame}
    catalog={{ value: catalog }}
    templates={{ value: templates }}
    view={view}
  >
    <WorkspaceSection view={view} />
  </WorkspaceFrame>
)

export const WorkspacePageFailure = ({ requestId }: { requestId?: string }) => {
  const t = useTranslations('containerWorkspaces.page')
  return (
    <StandardPage>
      <PageHeader page='/machines/containers/[id]' />
      <PageContent>
        <PageLoadFailure
          requestId={requestId}
          title={t('loadFailed.title')}
          description={t('loadFailed.description')}
          backAction={{ label: t('backToMachines'), href: pagePath('/machines'), variant: 'ghost' }}
        />
      </PageContent>
    </StandardPage>
  )
}
