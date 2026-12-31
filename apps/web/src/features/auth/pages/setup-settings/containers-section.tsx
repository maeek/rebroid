'use client'

import { useTranslations } from 'next-intl'
import { Checkbox } from '@/components/ui/checkbox'
import { chosenSurfaceClassName, controlHoverClassName, controlSurfaceClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { starterImages, type StarterImageId } from '@/shared/model/setup/starter-images'
import { SettingsItem, SettingsSection } from '@/shared/ui/settings/settings-layout'

export const ContainersSetupSection = ({
  images,
  disabled,
  onChange
}: {
  images: readonly StarterImageId[]
  disabled: boolean
  onChange: (images: StarterImageId[]) => void
}) => {
  const t = useTranslations('auth.setupSettings.containers')
  return (
    <SettingsSection title={t('title')}>
      <SettingsItem
        title={t('apps')}
        description={t('appsDescription')}
        className='@max-[48rem]/settings-panel:flex-col @max-[48rem]/settings-panel:items-stretch'
      >
        <div
          role='group'
          aria-label={t('apps')}
          className='flex flex-wrap gap-2'
        >
          {starterImages.map(({ id, name }) => {
            const checked = images.includes(id)
            return (
              <label
                key={id}
                htmlFor={`setup-app-${id}`}
                data-chosen={checked || undefined}
                className={cn(
                  controlSurfaceClassName,
                  chosenSurfaceClassName,
                  !disabled && controlHoverClassName,
                  'flex min-h-9 cursor-pointer items-center gap-2 rounded-control px-3 text-sm font-medium has-[[data-disabled]]:cursor-not-allowed touch:min-h-11'
                )}
              >
                <Checkbox
                  id={`setup-app-${id}`}
                  checked={checked}
                  disabled={disabled}
                  onCheckedChange={() =>
                    onChange(
                      starterImages
                        .map(image => image.id)
                        .filter(image => (image === id ? !checked : images.includes(image)))
                    )
                  }
                />
                {name}
              </label>
            )
          })}
        </div>
      </SettingsItem>
    </SettingsSection>
  )
}
