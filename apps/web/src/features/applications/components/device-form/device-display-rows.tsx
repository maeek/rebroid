import {
  defaultRedroidDisplayProfileId,
  getRedroidDisplayProfile,
  redroidDisplayProfiles
} from '@rebroid/android-application-core/redroid-runtime'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SettingsBlock, SettingsField } from '@/shared/ui/settings/settings-layout'
import { DefaultTag } from './default-tag'
import { customDisplayFields, getCustomDisplayConfig, type DeviceDisplayValues } from './display-values'

type DisplayKind = 'phone' | 'tablet' | 'custom'

const kindOptions = [
  { value: 'phone', label: 'Phone' },
  { value: 'tablet', label: 'Tablet' },
  { value: 'custom', label: 'Custom' }
] as const satisfies readonly { value: DisplayKind; label: string }[]

const kindLabels: Record<DisplayKind, string> = { phone: 'Phone', tablet: 'Tablet', custom: 'Custom' }

export const displayKind = (profileId: string): DisplayKind =>
  profileId === 'custom' ? 'custom' : getRedroidDisplayProfile(profileId).kind

const firstProfileOf = (kind: 'phone' | 'tablet') => {
  const preferred = getRedroidDisplayProfile(defaultRedroidDisplayProfileId)
  return preferred.kind === kind ? preferred : redroidDisplayProfiles.find(profile => profile.kind === kind)
}

const describeDisplay = (values: DeviceDisplayValues) => {
  const kind = displayKind(values.redroidDisplayProfileId)
  if (kind !== 'custom') {
    const profile = getRedroidDisplayProfile(values.redroidDisplayProfileId)
    return `${kindLabels[kind]} · ${profile.width} × ${profile.height} px · ${profile.dpi} dpi`
  }
  const custom = getCustomDisplayConfig(values)
  return custom
    ? `Custom · ${custom.width} × ${custom.height} px · ${custom.dpi} dpi`
    : 'Enter a width, height and density.'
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
            Display
            <DefaultTag show={isDefault} />
          </>
        }
        description={describeDisplay(values)}
        modified={modified}
      >
        <SegmentedControl
          aria-label='Display'
          value={kind}
          options={kindOptions}
          disabled={disabled}
          onValueChange={changeKind}
        />
      </SettingsField>
      {sizes.length > 1 ? (
        <SettingsField
          label='Screen size'
          description={selectedProfile.description.replace(' x ', ' × ')}
          contentClassName='w-full max-w-md @min-[64rem]/settings-panel:max-w-xl'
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
                  {profile.label} · {profile.description}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingsField>
      ) : null}
      {kind === 'custom' ? (
        <SettingsBlock>
          <div className='grid max-w-xl grid-cols-3 gap-3 sm:ms-auto'>
            {customDisplayFields.map(([label, key]) => (
              <FormField
                key={key}
                label={label}
                error={fieldErrors?.[key]?.join(' ')}
                layout='vertical'
              >
                <Input
                  type='number'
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
