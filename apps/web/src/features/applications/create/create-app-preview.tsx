'use client'

import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { fullPermissions } from '@/shared/permissions/permissions'
import { EditorPage } from '@/shared/ui/page/editor-page'
import { EgressRouteApiProvider } from '../components/egress-route/egress-route-api'
import { egressRoutePreviewApi } from '../components/egress-route/egress-route-preview-api'
import { CreateAppForm } from './create-app-form'

// Previews run without a session, so the gateway list is answered locally.
const previewEgressRouteApi = egressRoutePreviewApi()

/** Uses the real form on the gated layout-contract route; no production entrypoint. */
export const CreateAppPreview = () => (
  <main className='min-h-screen bg-background pt-(--console-top-inset)'>
    <EditorPage
      width='full'
      className='gap-2'
    >
      <EgressRouteApiProvider value={previewEgressRouteApi}>
        <CreateAppForm
          images={[]}
          initialSettings={defaultOrchestratorUiSettings}
          permissions={fullPermissions}
          canBuildImages={false}
        />
      </EgressRouteApiProvider>
    </EditorPage>
  </main>
)
