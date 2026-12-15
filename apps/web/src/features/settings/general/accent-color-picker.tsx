'use client'

import { useTranslations } from 'next-intl'
import { Skeleton } from '@/components/ui/skeleton'
import { focusRingClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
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
      <div
        role='radiogroup'
        aria-label={t('appearance.accent.label')}
        className='flex flex-wrap gap-2.5 p-1'
      >
        {accentColorPresets.map(preset => {
          if (loading)
            return (
              <Skeleton
                key={preset.id}
                className='size-7 rounded-full touch:size-10'
              />
            )

          return (
            <button
              key={preset.id}
              type='button'
              role='radio'
              aria-label={t(`appearance.accent.colors.${preset.id}`)}
              aria-checked={value === preset.id}
              className={cn(
                'size-7 shrink-0 cursor-pointer rounded-full border border-black/10 shadow-control outline-2 outline-offset-2 outline-transparent transition-[outline-color] duration-150 ease-out aria-checked:outline-foreground touch:size-10',
                focusRingClassName
              )}
              style={{ backgroundColor: `hsl(${preset.swatch})` }}
              onClick={() => onChange(preset.id)}
            />
          )
        })}
      </div>
    </SettingsField>
  )
}
