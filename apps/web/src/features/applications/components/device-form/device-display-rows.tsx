import {
  defaultRedroidDisplayProfileId,
  getRedroidDisplayProfile,
  redroidDisplayProfiles
} from '@rebroid/core/android/redroid-runtime'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { NumberInput } from '@/components/ui/number-input'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SettingsBlock, SettingsField } from '@/shared/ui/settings/settings-layout'
import { DefaultTag } from './default-tag'
import { customDisplayFields, getCustomDisplayConfig, type DeviceDisplayValues } from './display-values'

type DisplayKind = 'phone' | 'tablet' | 'custom'

export const displayKind = (profileId: string): DisplayKind =>
  profileId === 'custom' ? 'custom' : getRedroidDisplayProfile(profileId).kind

const firstProfileOf = (kind: 'phone' | 'tablet') => {
  const preferred = getRedroidDisplayProfile(defaultRedroidDisplayProfileId)
  return preferred.kind === kind ? preferred : redroidDisplayProfiles.find(profile => profile.kind === kind)
}

type DisplayTranslator = ReturnType<typeof useTranslations<'applications.components.deviceForm.display'>>

const describeDisplay = (t: DisplayTranslator, values: DeviceDisplayValues) => {
  const kind = displayKind(values.redroidDisplayProfileId)
  const size =
    kind === 'custom' ? getCustomDisplayConfig(values) : getRedroidDisplayProfile(values.redroidDisplayProfileId)
  if (!size) return t('incomplete')
  return t('summary', { kind: t(`kind.${kind}`), width: size.width, height: size.height, dpi: size.dpi })
}

type DeviceDisplayRowsProps = {
  values: DeviceDisplayValues
  onChange: (patch: Partial<DeviceDisplayValues>) => void
  isDefault: boolean
  /** Marks the display as an unsaved change. Defaults to differing from the platform default. */
  modified?: boolean
  disabled?: boolean
  fieldErrors?: Record<string, string[]>
}

/** Phone, tablet or custom, then the screen size within that kind or the exact custom dimensions. */
export const DeviceDisplayRows = ({
  values,
  onChange,
  isDefault,
  modified = !isDefault,
  disabled,
  fieldErrors
}: DeviceDisplayRowsProps) => {
  const t = useTranslations('applications.components.deviceForm.display')
  const kindOptions = (['phone', 'tablet', 'custom'] as const).map(value => ({ value, label: t(`kind.${value}`) }))
  const kind = displayKind(values.redroidDisplayProfileId)
  const selectedProfile = getRedroidDisplayProfile(values.redroidDisplayProfileId)
  const sizes = kind === 'custom' ? [] : redroidDisplayProfiles.filter(profile => profile.kind === kind)

  const changeKind = (next: DisplayKind) => {
    if (next === kind) return
    if (next === 'custom') {
      onChange({
        redroidDisplayProfileId: 'custom',
        redroidCustomDisplayWidth: String(selectedProfile.width),
        redroidCustomDisplayHeight: String(selectedProfile.height),
        redroidCustomDisplayDpi: String(selectedProfile.dpi)
      })
      return
    }
    const profile = firstProfileOf(next)
    if (profile) onChange({ redroidDisplayProfileId: profile.id })
  }

  return (
    <>
      <SettingsField
        label={
          <>
            {t('label')}
            <DefaultTag show={isDefault} />
          </>
        }
        description={describeDisplay(t, values)}
        modified={modified}
      >
        <SegmentedControl
          aria-label={t('label')}
          value={kind}
          options={kindOptions}
          disabled={disabled}
          onValueChange={changeKind}
        />
      </SettingsField>
      {sizes.length > 1 ? (
        <SettingsField
          label={t('screenSize')}
          description={selectedProfile.description.replace(' x ', ' × ')}
          wide
        >
          <Select
            value={values.redroidDisplayProfileId}
            disabled={disabled}
            onValueChange={id => onChange({ redroidDisplayProfileId: id })}
          >
            <SelectTrigger className='touch-control w-full'>
              <SelectValue>{selectedProfile.label}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {sizes.map(profile => (
                <SelectItem
                  key={profile.id}
                  value={profile.id}
                >
                  {`${profile.label} · ${profile.description}`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingsField>
      ) : null}
      {kind === 'custom' ? (
        <SettingsBlock>
          <div className='grid max-w-xl grid-cols-3 gap-3 sm:ms-auto'>
            {customDisplayFields.map(([labelId, key]) => (
              <FormField
                key={key}
                label={t(labelId)}
                error={fieldErrors?.[key]?.join(' ')}
                layout='vertical'
              >
                <NumberInput
                  className='w-full'
                  min={1}
                  disabled={disabled}
                  value={values[key]}
                  onChange={event => onChange({ [key]: event.target.value })}
                />
              </FormField>
            ))}
          </div>
        </SettingsBlock>
      ) : null}
    </>
  )
}
