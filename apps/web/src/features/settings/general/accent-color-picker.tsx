'use client'

import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { useTranslations } from 'next-intl'
import { Skeleton } from '@/components/ui/skeleton'
import { accentColorPresets, type AccentColor } from '@/shared/model/theme/accent-color'
import { SettingsField } from '@/shared/ui/settings/settings-layout'

export const AccentColorPicker = ({
  value,
  onChange,
  loading = false
}: {
  value: AccentColor
  onChange: (accentColor: AccentColor) => void
  loading?: boolean
}) => {
  const t = useTranslations('settingsGeneral')
  return (
    <SettingsField
      label={t('appearance.accent.label')}
      description={t('appearance.accent.description')}
    >
      <RadioGroup
        aria-label={t('appearance.accent.label')}
        value={value}
        onValueChange={(next: AccentColor) => onChange(next)}
        className='flex flex-wrap gap-2.5 p-1'
      >
        {accentColorPresets.map(preset =>
          loading ? (
            <Skeleton
              key={preset.id}
              className='size-7 rounded-full touch:size-10'
            />
          ) : (
            <Radio.Root
              key={preset.id}
              value={preset.id}
              aria-label={t(`appearance.accent.colors.${preset.id}`)}
              className='size-7 shrink-0 cursor-pointer rounded-full border border-black/10 shadow-control outline-2 outline-offset-2 outline-transparent transition-[outline-color,box-shadow] duration-150 ease-out focus-visible:ring-6 focus-visible:ring-ring/45 data-[checked]:outline-foreground touch:size-10'
              style={{ backgroundColor: `hsl(${preset.swatch})` }}
            />
          )
        )}
      </RadioGroup>
    </SettingsField>
  )
}
