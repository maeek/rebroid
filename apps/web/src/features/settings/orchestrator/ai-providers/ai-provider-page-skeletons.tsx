'use client'

import { IconPlus } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FormLoadingBoundary } from '@/components/ui/form-loading-boundary'
import { Skeleton } from '@/components/ui/skeleton'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { SettingsField } from '@/shared/ui/settings/settings-layout'
import { AiProvidersPageLayout } from './ai-providers-page-layout'
import { ProviderConnectionSection } from './provider-edit-form-sections'
import { ProviderEditorLayout } from './provider-editor-layout'
import { emptyProvider } from './provider-form-model'
import { ProviderHealthBannerContent } from './provider-health-badge'
import { ProviderModelDefaults } from './provider-model-defaults'
import { ProviderModelsGrid } from './provider-models-grid'
import { ProvidersGrid } from './providers-grid'

const noop = () => undefined

export const AiProvidersPageSkeleton = () => {
  const t = useTranslations('settingsOrchestrator.ai')
  return (
    <AiProvidersPageLayout
      actions={
        <Button
          type='button'
          disabled
        >
          <IconPlus className='size-4' />
          {t('addProvider')}
        </Button>
      }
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
        <SettingsField
          controlId='ai-context-suggestions'
          label={t('suggestions.label')}
          description={t('suggestions.description')}
        >
          <Skeleton className='h-6 w-10 rounded-full' />
        </SettingsField>
      }
    />
  )
}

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
