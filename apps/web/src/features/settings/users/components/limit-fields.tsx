'use client'

import { useTranslations } from 'next-intl'
import { NumberInput } from '@/components/ui/number-input'
import { Switch } from '@/components/ui/switch'
import { HostResourceTotal } from '@/shared/ui/platform/host-resource-total'
import { SettingsField, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { limitKeys, limitRange, limits, startingLimit, type LimitDraft, type LimitKey } from '../model/limits'
import type { FieldErrors } from './use-refused-fields'
import type { ResourceLimitBounds } from '@/shared/contracts/system-resources'
import type { ResourceQuota } from '@/shared/permissions/permissions'

/** One limit: a switch, and the amount beside it while there is one. */
const LimitControl = ({
  limit,
  label,
  value,
  saved,
  bounds,
  disabled,
  onChange,
  id,
  ...field
}: {
  limit: LimitKey
  label: string
  value: string | null
  saved: ResourceQuota
  bounds?: ResourceLimitBounds | null
  disabled: boolean
  onChange: (value: string | null) => void
  id?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean
}) => {
  const t = useTranslations('settingsUsers.limits')
  const { min, max } = limitRange(limit, bounds)
  return (
    <div className='flex min-w-0 flex-wrap items-center justify-end gap-3'>
      {value === null ? null : (
        <NumberInput
          {...field}
          aria-label={label}
          value={value}
          min={min}
          max={max}
          step={limits[limit].step}
          inputMode={limits[limit].whole ? 'numeric' : 'decimal'}
          unit={t(`${limit}.unit`, { count: Number(value) || 0 })}
          disabled={disabled}
          onChange={event => onChange(event.target.value)}
        />
      )}
      <Switch
        id={id}
        aria-describedby={field['aria-describedby']}
        checked={value !== null}
        disabled={disabled}
        onCheckedChange={limited => onChange(limited ? startingLimit(limit, saved) : null)}
      />
    </div>
  )
}

/** The limits of a group, each on or off. `saved` is what an edited limit returns to when it is turned on again. */
export const LimitFields = ({
  draft,
  saved,
  bounds,
  errors,
  disabled = false,
  onChange
}: {
  draft: LimitDraft
  saved: ResourceQuota
  /** What the host has. Missing until it is read. */
  bounds?: ResourceLimitBounds | null
  errors: FieldErrors
  disabled?: boolean
  onChange: (patch: Partial<LimitDraft>) => void
}) => {
  const t = useTranslations('settingsUsers.limits')
  return (
    <SettingsSection
      title={t('title')}
      description={t('description')}
    >
      {limitKeys.map(key => {
        const { hostResource } = limits[key]
        return (
          <SettingsField
            key={key}
            field={key}
            label={t(`${key}.label`)}
            description={t(`${key}.description`)}
            error={errors[key]}
            hint={
              hostResource && draft[key] !== null ? (
                <HostResourceTotal
                  resource={hostResource}
                  capacity={bounds}
                />
              ) : undefined
            }
            hintPending={bounds == null}
          >
            <LimitControl
              limit={key}
              label={t(`${key}.label`)}
              value={draft[key]}
              saved={saved}
              bounds={bounds}
              disabled={disabled}
              onChange={value => onChange({ [key]: value })}
            />
          </SettingsField>
        )
      })}
    </SettingsSection>
  )
}

/** The words for limits that cannot be saved as they are typed. */
export const useLimitErrors = () => {
  const t = useTranslations('settingsUsers.limits')
  return (problems: readonly LimitKey[], bounds?: ResourceLimitBounds | null): FieldErrors =>
    Object.fromEntries(
      problems.map(key => [key, t(limits[key].whole ? 'outOfRangeWhole' : 'outOfRange', limitRange(key, bounds))])
    )
}
