'use client'

import { useTranslations } from 'next-intl'
import { FormLoadingBoundary } from '@/components/ui/form-loading-boundary'
import { Skeleton } from '@/components/ui/skeleton'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { SettingsBlock } from '@/shared/ui/settings/settings-layout'
import { AiProvidersPageLayout } from './ai-providers-page-layout'
import { ProviderConnectionSection } from './provider-edit-form-sections'
import { ProviderEditorLayout } from './provider-editor-layout'
import { emptyProvider } from './provider-form-model'
import { ProviderHealthBannerContent } from './provider-health-badge'
import { ProviderModelDefaults } from './provider-model-defaults'
import { ProviderModelsGrid } from './provider-models-grid'
import { ProvidersGrid } from './providers-grid'

const noop = () => undefined

export const AiProvidersPageSkeleton = () => (
  <AiProvidersPageLayout
    actions={<Skeleton className='h-9 w-32' />}
    breadcrumbRefresh={
      <PlatformPageRefreshButton
        disabled
        onRefresh={noop}
      />
    }
    providers={
      <ProvidersGrid
        providers={[]}
        loading
        busyId={null}
        selectedIds={new Set()}
        onSelectedIdsChange={noop}
        onEnableSelected={noop}
        onDisableSelected={noop}
        onDeleteSelected={noop}
        onEdit={noop}
        onSetEnabled={noop}
        onDelete={noop}
      />
    }
    suggestions={
      <SettingsBlock className='flex items-center justify-between gap-4'>
        <div
          data-testid='ai-context-suggestions-skeleton'
          className='grid gap-2'
        >
          <Skeleton className='h-4 w-36' />
          <Skeleton className='h-3 w-72 max-w-full' />
        </div>
        <Skeleton className='h-6 w-10 rounded-full' />
      </SettingsBlock>
    }
  />
)

export const AiProviderEditPageSkeleton = () => {
  const t = useTranslations('settingsOrchestrator')
  return (
    <ProviderEditorLayout
      provider={{ ...emptyProvider(), label: t('ai.providerTitle') }}
      loading
      health={<ProviderHealthBannerContent loading />}
    >
      <FormLoadingBoundary>
        <ProviderConnectionSection
          provider={emptyProvider()}
          disabled
          onChange={noop}
        />
      </FormLoadingBoundary>
      <ProviderModelDefaults
        models={[]}
        disabled
        loading
        onChange={noop}
      />
      <ProviderModelsGrid
        initialProvider={emptyProvider()}
        modelRows={[]}
        loading
        disabled
        onAddModel={() => false}
        onBulkRemoveModels={noop}
        onBulkUpdateModels={noop}
        onDownloadModel={() => Promise.resolve()}
        onRemoveModel={noop}
        onUpdateModel={noop}
        isDownloadingModel={false}
        isLoadingRemoteModels={false}
        modelDownloads={{}}
        remoteModels={[]}
        remoteModelsError={null}
        onLoadRemoteModels={noop}
      />
    </ProviderEditorLayout>
  )
}
