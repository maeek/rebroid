import { Fragment } from 'react'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { FormLoadingBoundary } from '@/components/ui/form-loading-boundary'
import { Input } from '@/components/ui/input'
import { InlineUnitInput } from '@/components/ui/numeric-unit-input'
import { Section } from '@/components/ui/section'
import { DetailFields } from '@/shared/ui/detail-fields'
import { ServiceConnectionLinks } from '@/shared/ui/platform/service-connection-links'
import { serviceContainerField } from '@/shared/ui/platform/service-container-field'
import { serviceMeta, type ServiceId } from './service-definitions'
import type { ServiceContainer } from '@/shared/contracts/diagnostics'
import type { OptionalServiceUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'

export const ServiceConnectionSection = ({
  serviceId,
  settings,
  container,
  disabled,
  loading,
  errors,
  onChange
}: {
  serviceId: ServiceId
  settings: OptionalServiceUiSettings
  container?: ServiceContainer
  disabled: boolean
  loading: boolean
  errors?: Partial<Record<keyof OptionalServiceUiSettings, string[]>>
  onChange: (patch: Partial<OptionalServiceUiSettings>) => void
}) => {
  const t = useTranslations('platformServices.connection')
  const FieldsBoundary = loading ? FormLoadingBoundary : Fragment
  const meta = serviceMeta[serviceId]
  return (
    <Section
      surface='panel'
      title={t('title')}
      contentClassName='gap-6'
    >
      <FieldsBoundary>
        <div className='grid gap-x-form-column gap-y-4 md:grid-cols-2'>
          <FormField
            layout='vertical'
            label={t('endpoint')}
            field='endpoint'
            description={t(`endpointDescription.${serviceId}`)}
            error={errors?.endpoint?.[0]}
          >
            <Input
              disabled={disabled}
              value={settings.endpoint ?? ''}
              placeholder={meta.endpointPlaceholder}
              onChange={event => onChange({ endpoint: event.target.value })}
            />
          </FormField>
          <FormField
            layout='vertical'
            label={t('timeout')}
            field='timeoutMs'
            description={t('timeoutDescription')}
            error={errors?.timeoutMs && t('timeoutError', { min: 100, max: 120_000 })}
          >
            <InlineUnitInput
              unit='ms'
              min={100}
              max={120000}
              disabled={disabled}
              value={Number.isNaN(settings.timeoutMs) ? '' : settings.timeoutMs}
              onChange={event => onChange({ timeoutMs: event.target.valueAsNumber })}
            />
          </FormField>
        </div>
      </FieldsBoundary>
      {!loading && container ? (
        <>
          <DetailFields fields={[serviceContainerField(container)]} />
          <ServiceConnectionLinks
            containerId={container.id}
            showContainerLink={false}
          />
        </>
      ) : null}
    </Section>
  )
}
