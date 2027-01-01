'use client'

import { FormLoadingBoundary } from '@/components/ui/form-loading-boundary'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { useShellUser } from '@/shared/model/shell-user-context'
import { fullPermissions } from '@/shared/permissions/permissions'
import { EditorPage } from '@/shared/ui/page/editor-page'
import { CreateAppForm } from './create-app-form'

/** A blank form, without the image, because an administrator chooses which one is the default. */
export const CreateAppPageLoading = () => (
  <FormLoadingBoundary blank>
    <EditorPage
      width='full'
      className='gap-2'
    >
      <CreateAppForm
        images={[]}
        imagesRead='waiting'
        initialSettings={defaultOrchestratorUiSettings}
        permissions={useShellUser()?.permissions ?? fullPermissions}
        canBuildImages={false}
        loading
      />
    </EditorPage>
  </FormLoadingBoundary>
)
