'use client'

import { useId, type ReactNode } from 'react'
import { RadioGroup } from '@base-ui/react/radio-group'
import {
  IconDeviceDesktop,
  IconLanguage,
  IconLayoutNavbar,
  IconLayoutSidebarRight,
  IconPalette
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { useTheme } from 'next-themes'
import { appThemeOptions } from '@/components/ui/theme-toggle'
import { AccentColorPicker } from '@/features/settings/general/accent-color-picker'
import { useHydrated } from '@/hooks/use-hydrated'
import { viewerPlacementOptions, type ViewerPlacement } from '@/shared/model/settings/viewer-placement'
import { useViewerPlacement } from '@/shared/model/settings/viewer-placement-context'
import { useThemeTransition } from '@/shared/model/theme/use-theme-transition'
import { LanguageSelect } from '@/shared/ui/language/language-select'
import { SettingsBlock, SettingsField, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { ThemePreview, ViewerLayoutPreview } from './appearance-previews'
import { PreviewOptionCard, PreviewOptionCardPlaceholders, previewOptionGridClassName } from './preview-option-card'
import type { Locale } from '@/i18n/locales'
import type { AccentColor } from '@/shared/model/theme/accent-color'

/** A labelled row whose control fills the row under its label, such as a group of preview cards. */
const PickerBlock = ({
  label,
  description,
  children
}: {
  label: ReactNode
  description: ReactNode
  children: (ids: { labelId: string; descriptionId: string }) => ReactNode
}) => {
  const labelId = useId()
  const descriptionId = useId()
  return (
    <SettingsBlock className='grid gap-3'>
      <div className='grid min-w-0 gap-1'>
        <p
          id={labelId}
          className='text-sm leading-5 font-medium touch:text-base/6'
        >
          {label}
        </p>
        <p
          id={descriptionId}
          className='text-xs leading-relaxed text-foreground-muted touch:text-sm/5'
        >
          {description}
        </p>
      </div>
      {children({ labelId, descriptionId })}
    </SettingsBlock>
  )
}

export const AppearanceSettings = ({
  accentColor,
  onAccentColorChange,
  loading = false
}: {
  accentColor: AccentColor
  onAccentColorChange: (color: AccentColor) => void
  loading?: boolean
}) => {
  const t = useTranslations('settingsGeneral')
  return (
    <SettingsSection
      icon={<IconPalette />}
      title={t('appearance.title')}
    >
      <ThemeField
        accentColor={accentColor}
        loading={loading}
      />
      <AccentColorPicker
        value={accentColor}
        loading={loading}
        onChange={onAccentColorChange}
      />
    </SettingsSection>
  )
}

const ThemeField = ({ accentColor, loading }: { accentColor: AccentColor; loading: boolean }) => {
  const { theme } = useTheme()
  const setTheme = useThemeTransition()
  const hydrated = useHydrated()
  const t = useTranslations('settingsGeneral')
  const tUi = useTranslations('ui')
  return (
    <PickerBlock
      label={t('appearance.theme.label')}
      description={t('appearance.theme.description')}
    >
      {({ labelId, descriptionId }) =>
        loading ? (
          <PreviewOptionCardPlaceholders titles={appThemeOptions.map(({ value }) => tUi(`theme.${value}`))} />
        ) : (
          <RadioGroup
            aria-labelledby={labelId}
            aria-describedby={descriptionId}
            // The stored theme is only known in the browser.
            value={hydrated ? (theme ?? '') : ''}
            disabled={!hydrated}
            onValueChange={(value: string) => setTheme(value)}
            className={previewOptionGridClassName}
          >
            {appThemeOptions.map(({ value, Icon }) => (
              <PreviewOptionCard
                key={value}
                value={value}
                icon={<Icon aria-hidden />}
                title={tUi(`theme.${value}`)}
                preview={
                  <ThemePreview
                    theme={value}
                    accentColor={accentColor}
                  />
                }
              />
            ))}
          </RadioGroup>
        )
      }
    </PickerBlock>
  )
}

const viewerPlacementIcons = {
  right: IconLayoutSidebarRight,
  top: IconLayoutNavbar
} satisfies Record<ViewerPlacement, unknown>

export const ViewerSettings = ({ loading = false }: { loading?: boolean }) => {
  const { placement, setPlacement } = useViewerPlacement()
  const t = useTranslations('settingsGeneral')
  return (
    <SettingsSection
      icon={<IconDeviceDesktop />}
      title={t('viewer.title')}
    >
      <PickerBlock
        label={t('appearance.viewerPlacement.label')}
        description={t('appearance.viewerPlacement.description')}
      >
        {({ labelId, descriptionId }) => (
          <>
            {loading ? (
              <PreviewOptionCardPlaceholders
                titles={viewerPlacementOptions.map(({ value }) => t(`appearance.viewerPlacement.options.${value}`))}
              />
            ) : (
              <RadioGroup
                aria-labelledby={labelId}
                aria-describedby={descriptionId}
                value={placement}
                onValueChange={(value: ViewerPlacement) => setPlacement(value)}
                className={previewOptionGridClassName}
              >
                {viewerPlacementOptions.map(({ value }) => {
                  const Icon = viewerPlacementIcons[value]
                  return (
                    <PreviewOptionCard
                      key={value}
                      value={value}
                      icon={<Icon aria-hidden />}
                      title={t(`appearance.viewerPlacement.options.${value}`)}
                      preview={<ViewerLayoutPreview placement={value} />}
                    />
                  )
                })}
              </RadioGroup>
            )}
            <p className='rounded-control bg-surface-band/45 px-3 py-2 text-xs leading-relaxed text-foreground-muted touch:text-sm/5'>
              {t('appearance.viewerPlacement.narrowScreens')}
            </p>
          </>
        )}
      </PickerBlock>
    </SettingsSection>
  )
}

export const LanguageSettings = ({
  locale,
  onLocaleChange,
  disabled
}: {
  locale: Locale
  onLocaleChange: (locale: Locale) => void
  disabled: boolean
}) => {
  const tCommon = useTranslations('common')
  const t = useTranslations('settingsGeneral')
  return (
    <SettingsSection
      icon={<IconLanguage />}
      title={tCommon('language.label')}
    >
      <SettingsField
        label={tCommon('language.label')}
        description={t('language.description')}
      >
        <LanguageSelect
          value={locale}
          onValueChange={onLocaleChange}
          disabled={disabled}
          className='w-60 max-w-full'
        />
      </SettingsField>
    </SettingsSection>
  )
}
