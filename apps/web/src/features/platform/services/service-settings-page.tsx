'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { z } from 'zod'
import { FieldChangesProvider, fieldValuesEqual } from '@/components/ui/field-changes'
import { useFailureText } from '@/hooks/use-failure-text'
import { useRouterRefresh } from '@/hooks/use-router-refresh'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { toast } from '@/hooks/use-toast'
import { firewallServiceSettingsSchema } from '@/shared/contracts/firewall-service-settings'
import { ocrServiceSettingsSchema } from '@/shared/contracts/ocr-service-settings'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { saveOrchestratorUiSettings } from '@/shared/model/settings/use-orchestrator-ui-settings'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { ServiceConnectionLinks } from '@/shared/ui/platform/service-connection-links'
import { serviceContainerField } from '@/shared/ui/platform/service-container-field'
import { ServiceDetailLayout } from '@/shared/ui/platform/service-detail-layout'
import { ServiceSummarySection } from '@/shared/ui/platform/service-summary-section'
import { ResourceLink } from '@/shared/ui/resource-link'
import { SettingsSections } from '@/shared/ui/settings/settings-layout'
import { UnsavedChangesBar } from '@/shared/ui/settings/unsaved-changes-bar'
import { UnsavedChangesGuard } from '@/shared/ui/unsaved-changes-dialog'
import { OcrServiceFields } from './ocr-service-fields'
import { ServiceConnectionSection } from './service-connection-section'
import { serviceMeta, type ServiceId } from './service-definitions'
import type { ServiceContainer, ServiceHealth } from '@/shared/contracts/diagnostics'
import type { OcrServiceUiSettings, OptionalServicesUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'

const settingsSchemas: { [Id in ServiceId]: z.ZodType<OptionalServicesUiSettings[Id]> } = {
  ocr: ocrServiceSettingsSchema,
  firewall: firewallServiceSettingsSchema
}

export const ServiceSettingsPage = <Id extends ServiceId>({
  serviceId,
  initialHealth,
  initialSettings,
  container,
  requestId,
  loading = false,
  children
}: {
  serviceId: Id
  initialHealth?: ServiceHealth
  initialSettings?: OptionalServicesUiSettings[Id]
  container?: ServiceContainer
  requestId?: string
  loading?: boolean
  children?: ReactNode
}) => {
  const t = useTranslations('platformServices')
  const failureText = useFailureText()
  const { isRefreshing: refreshing, refresh } = useRouterRefresh()
  const [saving, setSaving] = useState(false)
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
    saveFeedback.resetSaveFeedback()
    setSaving(true)
    try {
      const services: Partial<OptionalServicesUiSettings> = {}
      services[serviceId] = parsed.data
      const result = await saveOrchestratorUiSettings({ services })
      const savedSettings = result.services[serviceId]
      setForm({ draft: savedSettings, saved: savedSettings })
      saveFeedback.confirmSaved(JSON.stringify(savedSettings))
      refresh()
    } catch (error) {
      toast({
        title: t(`settingsPage.${messageId}.saveFailed`),
        ...failureText.toastFields(error),
        variant: 'danger'
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <FieldChangesProvider
      value={draft}
      baseline={loading ? undefined : saved}
    >
      <ServiceDetailLayout
        title={t(`settingsPage.${messageId}.title`)}
        navigation={{ section: { label: t('page.section'), href: '/admin' } }}
        loading={loading}
        health={unavailable ? undefined : initialHealth}
        healthNotice={{
          title: unavailable ? t(`settingsPage.${messageId}.unavailable`) : undefined,
          description: unavailable ? t('settingsPage.unavailableDescription') : undefined,
          requestId,
          actions:
            !unavailable && !enabled ? (
              <ResourceLink href={`/platform/features#${meta.featureKey}`}>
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
          </SettingsSections>
        ) : null}
        {children}
        <UnsavedChangesBar
          changeCount={loading ? 0 : Math.max(changeCount, hasChanges ? 1 : 0)}
          saving={saving}
          saved={saveFeedback.saved}
          disabled={disabled}
          saveDisabled={!parsed.success}
          onSave={() => void save()}
          onDiscard={discard}
        />
      </ServiceDetailLayout>
      <UnsavedChangesGuard
        dirty={!loading && hasChanges}
        onDiscard={discard}
      />
    </FieldChangesProvider>
  )
}
