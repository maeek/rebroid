import { IconPlugConnected } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Input } from '@/components/ui/input'
import { NumberInput } from '@/components/ui/number-input'
import { Skeleton } from '@/components/ui/skeleton'
import { SettingsField, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { serviceMeta, type ServiceId } from './service-definitions'
import type { OptionalServiceUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'

export const ServiceConnectionSection = ({
  serviceId,
  settings,
  disabled,
  loading,
  errors,
  onChange
}: {
  serviceId: ServiceId
  settings: OptionalServiceUiSettings
  disabled: boolean
  loading: boolean
  errors?: Partial<Record<keyof OptionalServiceUiSettings, string[]>>
  onChange: (patch: Partial<OptionalServiceUiSettings>) => void
}) => {
  const t = useTranslations('platformServices.connection')
  const meta = serviceMeta[serviceId]
  return (
    <SettingsSection
      icon={<IconPlugConnected />}
      title={t('title')}
      description={t('description')}
    >
      <SettingsField
        label={t('endpoint')}
        field='endpoint'
        controlId={`${serviceId}-endpoint`}
        description={t(`endpointDescription.${serviceId}`)}
        error={errors?.endpoint?.[0]}
        wide
      >
        {loading ? (
          <Skeleton className='touch-control h-9 w-full' />
        ) : (
          <Input
            id={`${serviceId}-endpoint`}
            className='w-full'
            disabled={disabled}
            value={settings.endpoint ?? ''}
            placeholder={meta.endpointPlaceholder}
            autoComplete='off'
            spellCheck={false}
            onChange={event => onChange({ endpoint: event.target.value })}
          />
        )}
      </SettingsField>
      <SettingsField
        label={t('timeout')}
        field='timeoutMs'
        controlId={`${serviceId}-timeout`}
        description={t('timeoutDescription')}
        error={errors?.timeoutMs && t('timeoutError', { min: 100, max: 120_000 })}
      >
        {loading ? (
          <Skeleton className='touch-control h-9 w-44' />
        ) : (
          <NumberInput
            id={`${serviceId}-timeout`}
            unit='ms'
            min={100}
            max={120000}
            disabled={disabled}
            value={Number.isNaN(settings.timeoutMs) ? '' : settings.timeoutMs}
            onChange={event => onChange({ timeoutMs: event.target.valueAsNumber })}
          />
        )}
      </SettingsField>
    </SettingsSection>
  )
}
