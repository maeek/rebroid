'use client'

import { RadioGroup } from '@base-ui/react/radio-group'
import { useTranslations } from 'next-intl'
import { accentColorPresets, type AccentColor } from '@/shared/model/theme/accent-color'
import { ColorSwatch, ColorSwatchSkeleton, colorSwatchesClassName } from '@/shared/ui/color-swatch'
import { SettingsField } from '@/shared/ui/settings/settings-layout'

export const AccentColorPicker = ({
  value,
  onChange,
  setByTheme,
  loading = false
}: {
  value: AccentColor
  onChange: (accentColor: AccentColor) => void
  /** The name of the theme in use, when it has an accent of its own and the choice of the account waits. */
  setByTheme?: string
  loading?: boolean
}) => {
  const t = useTranslations('settingsGeneral')
  return (
    <SettingsField
      label={t('appearance.accent.label')}
      description={
        setByTheme ? t('appearance.accent.setByTheme', { theme: setByTheme }) : t('appearance.accent.description')
      }
    >
      <RadioGroup
        aria-label={t('appearance.accent.label')}
        value={value}
        disabled={setByTheme !== undefined}
        onValueChange={(next: AccentColor) => onChange(next)}
        className={colorSwatchesClassName}
      >
        {accentColorPresets.map(preset =>
          loading ? (
            <ColorSwatchSkeleton key={preset.id} />
          ) : (
            <ColorSwatch
              key={preset.id}
              value={preset.id}
              label={t(`appearance.accent.colors.${preset.id}`)}
              background={`hsl(${preset.swatch})`}
            />
          )
        )}
      </RadioGroup>
    </SettingsField>
  )
}
