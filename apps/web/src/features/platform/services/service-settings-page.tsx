'use client'

import { useState, type ReactNode } from 'react'
import { firewallServiceSettingsSchema, ocrServiceSettingsSchema } from '@rebroid/core/contracts/settings-forms'
import { useTranslations } from 'next-intl'
import { z } from 'zod'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { Skeleton } from '@/components/ui/skeleton'
import { useRouterRefresh } from '@/hooks/use-router-refresh'
import { useStreamed } from '@/hooks/use-streamed'
import { useValueChange } from '@/hooks/use-value-change'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { saveOrchestratorUiSettings } from '@/shared/model/settings/use-orchestrator-ui-settings'
import { pagePath, withHash } from '@/shared/navigation/path'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { ServiceConnectionLinks } from '@/shared/ui/platform/service-connection-links'
import { serviceContainerField } from '@/shared/ui/platform/service-container-field'
import { ServiceDetailLayout } from '@/shared/ui/platform/service-detail-layout'
import { ServiceSummarySection } from '@/shared/ui/platform/service-summary-section'
import { ResourceLink } from '@/shared/ui/resource-link'
import { SettingsSections } from '@/shared/ui/settings/settings-layout'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import { useSavedDraft } from '@/shared/ui/settings/use-saved-draft'
import { OcrServiceFields } from './ocr-service-fields'
import { ServiceConnectionSection } from './service-connection-section'
import { serviceMeta, type ServiceId } from './service-definitions'
import type { ServiceContainer, ServiceHealth } from '@/shared/contracts/diagnostics'
import type { OcrServiceUiSettings, OptionalServicesUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import type { Streamed } from '@/shared/model/streamed'

const settingsSchemas: { [Id in ServiceId]: z.ZodType<OptionalServicesUiSettings[Id]> } = {
  ocr: ocrServiceSettingsSchema,
  firewall: firewallServiceSettingsSchema
}

export const ServiceSettingsPage = <Id extends ServiceId>({
  serviceId,
  health: healthSource,
  initialSettings,
  container: containerSource,
  requestId,
  loading = false,
  notice,
  children
}: {
  serviceId: Id
  /** Undefined when it could not be read. The form does not wait for it. */
  health?: Streamed<ServiceHealth | undefined>
  initialSettings?: OptionalServicesUiSettings[Id]
  container?: Streamed<ServiceContainer | undefined>
  requestId?: string
  loading?: boolean
  /** What else is wrong for the whole page, above its sections. */
  notice?: ReactNode
  children?: ReactNode
}) => {
  const t = useTranslations('platformServices')
  const { isRefreshing: refreshing, refresh } = useRouterRefresh()
  const { isFeatureEnabled } = useFeatureFlags()
  const meta = serviceMeta[serviceId]
  const messageId: ServiceId = serviceId
  const enabled = isFeatureEnabled(meta.featureKey)
  const unavailable = !initialSettings
  // A refresh that fails keeps the form and what was typed into it.
  const [known, setKnown] = useState(initialSettings)
  useValueChange([initialSettings], () => setKnown(current => initialSettings ?? current))
  const schema = settingsSchemas[serviceId]
  const requestOf = (draft: OptionalServicesUiSettings[Id]) => ({ ...draft, endpoint: draft.endpoint?.trim() || null })
  const form = useSavedDraft<OptionalServicesUiSettings[Id], OptionalServicesUiSettings[Id]>({
    saved: known ?? defaultOrchestratorUiSettings.services[serviceId],
    toDraft: settings => settings,
    save: async draft => {
      const services: Partial<OptionalServicesUiSettings> = {}
      services[serviceId] = schema.parse(requestOf(draft))
      const result = await saveOrchestratorUiSettings({ services })
      refresh()
      return result.services[serviceId]
    },
    failed: t(`settingsPage.${messageId}.saveFailed`),
    loading: loading || !known
  })
  const settings = form.draft
  const disabled = form.disabled || unavailable || !enabled
  const parsed = schema.safeParse(requestOf(settings))
  const { data: health, current: healthKnown } = useStreamed(healthSource)
  const { data: container, current: containerKnown } = useStreamed(containerSource)
  const healthReading = healthSource !== undefined && !healthKnown
  const containerReading = containerSource !== undefined && !containerKnown
  // The answer of the read before stays while a refresh asks again.
  const healthLoading = !unavailable && healthReading && !health
  const containerLoading = containerReading && !container
  const serviceContainer = settings.endpoint === initialSettings?.endpoint ? container : undefined
  const errors = parsed.success || disabled ? undefined : z.flattenError(parsed.error).fieldErrors

  const changeSettings = (patch: Partial<OcrServiceUiSettings>) => form.change(patch)

  return (
    <FieldChangesProvider {...form.fieldChanges}>
      <ServiceDetailLayout
        page={meta.page}
        loading={loading}
        health={unavailable ? undefined : health}
        healthLoading={loading || healthLoading}
        healthNotice={{
          title: unavailable ? t(`settingsPage.${messageId}.unavailable`) : undefined,
          description: unavailable ? t('settingsPage.unavailableDescription') : undefined,
          requestId,
          actions:
            !unavailable && !enabled ? (
              <ResourceLink href={withHash(pagePath('/admin/system/features'), meta.featureKey)}>
                {t('settingsPage.manageFeature')}
              </ResourceLink>
            ) : undefined
        }}
        refresh={
          <PlatformPageRefreshButton
            refreshResult={{ version: initialSettings, succeeded: !unavailable }}
            disabled={loading || form.pending}
            isRefreshing={refreshing || healthReading || containerReading}
            onRefresh={refresh}
          />
        }
      >
        {notice}
        {loading || known ? (
          <SettingsSections>
            <ServiceConnectionSection
              serviceId={serviceId}
              settings={settings}
              disabled={disabled}
              loading={loading}
              errors={errors}
              onChange={changeSettings}
            />
            {'maxImageDimension' in settings ? (
              <OcrServiceFields
                settings={settings}
                disabled={disabled}
                loading={loading}
                errors={errors}
                onChange={changeSettings}
              />
            ) : null}
            {/* Last, so that nothing moves when the container is found or not. */}
            {!loading && containerLoading ? (
              <ServiceSummarySection
                title={t('service.title')}
                description={t('service.description')}
                facts={[{ label: t('service.container'), value: <Skeleton className='h-4 w-40' /> }]}
              />
            ) : null}
            {!loading && serviceContainer ? (
              <ServiceSummarySection
                title={t('service.title')}
                description={t('service.description')}
                facts={[serviceContainerField(serviceContainer, t('service.container'))]}
                headerActions={
                  <ServiceConnectionLinks
                    containerId={serviceContainer.id}
                    showContainerLink={false}
                  />
                }
              />
            ) : null}
          </SettingsSections>
        ) : null}
        {children}
        <UnsavedChanges
          {...form.bar}
          disabled={disabled}
          saveDisabled={!parsed.success}
        />
      </ServiceDetailLayout>
    </FieldChangesProvider>
  )
}
