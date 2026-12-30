'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { firewallServiceSettingsSchema, ocrServiceSettingsSchema } from '@rebroid/core/contracts/settings-forms'
import { useTranslations } from 'next-intl'
import { z } from 'zod'
import { FieldChangesProvider, fieldValuesEqual } from '@/components/ui/field-changes'
import { Skeleton } from '@/components/ui/skeleton'
import { useAction } from '@/hooks/use-action'
import { useRouterRefresh } from '@/hooks/use-router-refresh'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { useStreamed } from '@/hooks/use-streamed'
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
  children
}: {
  serviceId: Id
  /** Undefined when it could not be read. The form does not wait for it. */
  health?: Streamed<ServiceHealth | undefined>
  initialSettings?: OptionalServicesUiSettings[Id]
  container?: Streamed<ServiceContainer | undefined>
  requestId?: string
  loading?: boolean
  children?: ReactNode
}) => {
  const t = useTranslations('platformServices')
  const { isRefreshing: refreshing, refresh } = useRouterRefresh()
  const { run, pending: saving } = useAction()
  const [form, setForm] = useState({ draft: initialSettings, saved: initialSettings })
  const snapshot = useRef(JSON.stringify(initialSettings))
  const { isFeatureEnabled } = useFeatureFlags()
  const meta = serviceMeta[serviceId]
  const messageId: ServiceId = serviceId
  const enabled = isFeatureEnabled(meta.featureKey)
  const unavailable = !initialSettings
  const disabled = loading || saving || unavailable || !enabled
  const { draft, saved } = form
  const saveFeedback = useSaveFeedback(JSON.stringify(draft))
  const hasChanges = JSON.stringify(draft) !== JSON.stringify(saved)
  const changeCount =
    draft && saved
      ? (Object.keys(draft) as (keyof typeof draft)[]).filter(key => !fieldValuesEqual(draft[key], saved[key])).length
      : 0
  const settings = draft ?? defaultOrchestratorUiSettings.services[serviceId]
  const parsed = settingsSchemas[serviceId].safeParse(draft && { ...draft, endpoint: draft.endpoint?.trim() || null })
  const { data: health, current: healthKnown } = useStreamed(healthSource)
  const { data: container, current: containerKnown } = useStreamed(containerSource)
  // The answer of the read before stays while a refresh asks again.
  const healthLoading = !unavailable && healthSource !== undefined && !healthKnown && !health
  const containerLoading = containerSource !== undefined && !containerKnown && !container
  const serviceContainer = settings.endpoint === initialSettings?.endpoint ? container : undefined
  const errors = parsed.success || disabled ? undefined : z.flattenError(parsed.error).fieldErrors

  useEffect(() => {
    if (!initialSettings) return
    const next = JSON.stringify(initialSettings)
    if (snapshot.current === next) return
    snapshot.current = next
    setForm(current => ({
      saved: initialSettings,
      draft: JSON.stringify(current.draft) === JSON.stringify(current.saved) ? initialSettings : current.draft
    }))
  }, [initialSettings])

  const changeSettings = (patch: Partial<OcrServiceUiSettings>) =>
    setForm(current => ({ ...current, draft: current.draft && { ...current.draft, ...patch } }))

  const discard = () => setForm(current => ({ ...current, draft: current.saved }))

  const save = async () => {
    if (disabled || !hasChanges || !parsed.success) return
    await run(
      async () => {
        saveFeedback.resetSaveFeedback()
        const services: Partial<OptionalServicesUiSettings> = {}
        services[serviceId] = parsed.data
        const result = await saveOrchestratorUiSettings({ services })
        const savedSettings = result.services[serviceId]
        setForm({ draft: savedSettings, saved: savedSettings })
        saveFeedback.confirmSaved(JSON.stringify(savedSettings))
        refresh()
      },
      { failed: t(`settingsPage.${messageId}.saveFailed`) }
    )
  }

  return (
    <FieldChangesProvider
      value={draft}
      baseline={loading ? undefined : saved}
    >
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
            disabled={loading || saving}
            isRefreshing={refreshing}
            onRefresh={refresh}
          />
        }
      >
        {loading || draft ? (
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
          changeCount={loading ? 0 : Math.max(changeCount, hasChanges ? 1 : 0)}
          saving={saving}
          saved={saveFeedback.saved}
          disabled={disabled}
          saveDisabled={!parsed.success}
          onSave={() => void save()}
          onDiscard={discard}
        />
      </ServiceDetailLayout>
    </FieldChangesProvider>
  )
}
