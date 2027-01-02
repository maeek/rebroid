import { previewRegistries } from '@/features/container-workspaces/preview-data'
import { RegistriesPage, RegistriesPageLoading } from '@/features/container-workspaces/registries/registries-page'
import {
  previewOptionReads,
  previewOptions,
  previewTemplates
} from '@/features/container-workspaces/templates/preview-data'
import {
  NewTemplateLoading,
  NewTemplatePage,
  TemplateLoading,
  TemplatePage
} from '@/features/container-workspaces/templates/template-pages'
import { TemplatesPage, TemplatesPageLoading } from '@/features/container-workspaces/templates/templates-page'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'

/** The administrator's pages for workspaces. `&image=` opens a new one at its editor. */
export const workspaceTemplatePreviews = {
  workspaces: () => (
    <TemplatesPage
      source={{ value: { ok: true, data: { templates: previewTemplates } } }}
      groups={previewOptions.groups}
    />
  ),
  'workspaces-loading': () => <TemplatesPageLoading />,
  'workspace-registries': () => <RegistriesPage source={{ value: { ok: true, data: previewRegistries } }} />,
  'workspace-registries-loading': () => <RegistriesPageLoading />,
  'workspace-new': () => (
    <FeatureFlagsProvider>
      <NewTemplatePage {...previewOptionReads} />
    </FeatureFlagsProvider>
  ),
  'workspace-new-loading': () => <NewTemplateLoading />,
  'workspace-edit': () => (
    <FeatureFlagsProvider>
      <TemplatePage
        {...previewOptionReads}
        template={previewTemplates[1]}
      />
    </FeatureFlagsProvider>
  ),
  'workspace-edit-loading': () => <TemplateLoading />
}

export const isWorkspaceTemplatePreview = (
  editor: string | undefined
): editor is keyof typeof workspaceTemplatePreviews =>
  editor !== undefined && Object.hasOwn(workspaceTemplatePreviews, editor)
