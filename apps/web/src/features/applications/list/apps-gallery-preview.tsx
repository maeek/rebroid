'use client'

import { ShortcutList } from '@/features/shortcuts/shortcut-list'
import { actionOk } from '@/shared/actions/action-result'
import { toAppGalleryItem } from '@/shared/contracts/application-gallery'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { StandardPage } from '@/shared/ui/page/page-layout'
import { galleryPreviewApplications } from './apps-gallery-preview-data'
import { AppsList } from './apps-list'
import type { WorkflowShortcut } from '@/shared/contracts/workflow-shortcut'

const largeGallery = Array.from({ length: 1_000 }, (_, index) => {
  const suffix = String(index + 1).padStart(4, '0')
  return { ...galleryPreviewApplications[1], id: `gallery-app-${suffix}`, name: `Device ${suffix}` }
})

const savedShortcut: WorkflowShortcut = {
  id: 'preview-shortcut',
  name: 'Morning stock check',
  target: {
    kind: 'managed',
    targetDeviceId: 'gallery-app-1',
    startPolicy: 'require-running',
    profile: { binding: 'current' }
  },
  targetName: 'Warehouse scanner',
  workflowName: 'Check stock',
  automationId: 'stock-check',
  presentation: 'stay-here',
  revision: 1,
  schemaVersion: 1,
  createdAt: '',
  updatedAt: ''
}

export const AppsGalleryPreview = ({
  withSnapshot = false,
  large = false,
  shortcuts
}: {
  withSnapshot?: boolean
  large?: boolean
  shortcuts?: 'empty' | 'saved'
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
      shortcuts={
        shortcuts && (
          <ShortcutList
            scope='managed'
            ownerId='preview-owner'
            initial={actionOk(shortcuts === 'saved' ? [savedShortcut] : [])}
            canStart
            canPinProfile
          />
        )
      }
    />
  </StandardPage>
)
