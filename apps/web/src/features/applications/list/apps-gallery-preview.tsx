'use client'

import { toAppGalleryItem } from '@/shared/contracts/application-gallery'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { StandardPage } from '@/shared/ui/page/page-layout'
import { galleryPreviewApplications } from './apps-gallery-preview-data'
import { AppsList } from './apps-list'

const largeGallery = Array.from({ length: 1_000 }, (_, index) => {
  const suffix = String(index + 1).padStart(4, '0')
  return { ...galleryPreviewApplications[1], id: `gallery-app-${suffix}`, name: `Device ${suffix}` }
})

export const AppsGalleryPreview = ({
  withSnapshot = false,
  large = false
}: {
  withSnapshot?: boolean
  large?: boolean
}) => (
  <StandardPage gridToolbar>
    <AppsList
      canCreate
      canStart
      canStop
      canDelete
      canFilterByOwner
      canViewSnapshots={withSnapshot}
      yourApps={(large ? largeGallery : galleryPreviewApplications).map(app => ({
        ...toAppGalleryItem(app),
        ...(withSnapshot && app.id === 'gallery-app-1'
          ? { status: 'running' as const, lifecycleStage: 'ready' as const, running: true }
          : {})
      }))}
      currentOwnerUserId='preview-owner'
      initialSettings={defaultOrchestratorUiSettings}
    />
  </StandardPage>
)
