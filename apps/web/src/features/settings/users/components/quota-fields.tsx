'use client'

import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { NumberSliderField } from '@/components/ui/number-slider-field'
import { maxIdleMinutes, minutesFromSeconds, secondsFromMinutes } from '@/shared/model/settings/idle-timeout'
import { DetailFields } from '@/shared/ui/detail-fields'
import { HostResourceTotal } from '@/shared/ui/platform/host-resource-total'
import type { ResourceLimitBounds } from '@/shared/contracts/system-resources'
import type { ResourceQuota } from '@/shared/permissions/permissions'

type QuotaKey = keyof ResourceQuota

type QuotaField = {
  key: QuotaKey
  min: number
  max: number
  step?: number
  hostResource?: 'ram' | 'cpu'
}

const quotaFields: QuotaField[] = [
  {
    key: 'maxOpenApps',
    min: 1,
    max: 20
  },
  {
    key: 'maxSessionSeconds',
    min: 1,
    max: maxIdleMinutes
  },
  {
    key: 'maxMemoryMb',
    min: 128,
    max: 65536,
    hostResource: 'ram'
  },
  {
    key: 'maxCpuCpus',
    min: 0.1,
    max: 64,
    step: 0.1,
    hostResource: 'cpu'
  }
]

/** Quotas are shown in the unit people set them in: the session limit is stored in seconds and shown in minutes. */
const shownQuota = (key: QuotaKey, value: number) => (key === 'maxSessionSeconds' ? minutesFromSeconds(value) : value)

const valueToInput = (key: QuotaKey, value: number | null | undefined) =>
  value === null || value === undefined ? '' : String(shownQuota(key, value))

export const QuotaFields = ({
  quotas,
  resourceLimits,
  onChange
}: {
  quotas: Partial<ResourceQuota>
  resourceLimits?: ResourceLimitBounds | null
  onChange: (quotas: Partial<ResourceQuota>) => void
}) => {
  const t = useTranslations('settingsUsers.quotas')
  const setQuota = (key: QuotaKey, value: string) => {
    const number = value.trim() === '' ? null : Number(value)
    onChange({
      ...quotas,
      [key]: number !== null && key === 'maxSessionSeconds' ? secondsFromMinutes(number) : number
    })
  }

  const maxForField = (field: QuotaField) => {
    if (field.key === 'maxMemoryMb') {
      return resourceLimits?.maxMemoryMb ?? field.max
    }

    if (field.key === 'maxCpuCpus') {
      return resourceLimits?.maxCpuCpus ?? field.max
    }

    return field.max
  }

  return (
    <div className='grid gap-x-form-column gap-y-4 sm:grid-cols-2'>
      {quotaFields.map(field => (
        <FormField
          field={['quotas', field.key]}
          key={field.key}
          label={t(`${field.key}.label`)}
          resetAction={
            quotas[field.key] == null
              ? undefined
              : {
                  label: t('setUnlimited', { label: t(`${field.key}.label`) }),
                  onReset: () => setQuota(field.key, '')
                }
          }
          description={t(`${field.key}.description`)}
          hint={
            field.hostResource ? (
              <HostResourceTotal
                resource={field.hostResource}
                capacity={resourceLimits}
              />
            ) : undefined
          }
          hintPending={resourceLimits == null}
          layout='vertical'
        >
          <NumberSliderField
            showSlider={false}
            value={valueToInput(field.key, quotas[field.key])}
            min={field.min}
            max={maxForField(field)}
            step={field.step}
            placeholder={t('unlimited')}
            suffix={t(`${field.key}.suffix`)}
            inputSuffix={t(`${field.key}.unit`)}
            allowEmpty
            onValueChange={value => setQuota(field.key, value)}
          />
        </FormField>
      ))}
    </div>
  )
}

export const EffectiveQuotaFields = ({ quotas, loading }: { quotas?: ResourceQuota; loading?: boolean }) => {
  const t = useTranslations('settingsUsers.quotas')
  return (
    <DetailFields
      loading={loading}
      fields={quotaFields.map(field => {
        const value = quotas?.[field.key]
        return {
          label: t(`${field.key}.label`),
          value: value == null ? t('unlimited') : t(`${field.key}.value`, { value: shownQuota(field.key, value) })
        }
      })}
    />
  )
}
