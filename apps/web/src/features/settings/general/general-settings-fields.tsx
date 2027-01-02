'use client'

import { useId, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { useTheme } from 'next-themes'
import { ChoiceTiles, ChoiceTilesPlaceholder } from '@/components/ui/choice-tiles'
import { appThemeOptions } from '@/components/ui/theme-toggle'
import { AccentColorPicker } from '@/features/settings/general/accent-color-picker'
import { useHydrated } from '@/hooks/use-hydrated'
import { viewerPlacementOptions } from '@/shared/model/settings/viewer-placement'
import { useViewerPlacement } from '@/shared/model/settings/viewer-placement-context'
import { themeAccent } from '@/shared/model/theme/app-themes'
import { useThemeTransition } from '@/shared/model/theme/use-theme-transition'
import { LanguageSelect } from '@/shared/ui/language/language-select'
import { SettingsBlock, SettingsField, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { ThemePreview, ViewerLayoutPreview } from './appearance-previews'
import type { Locale } from '@/i18n/locales'
import type { AccentColor } from '@/shared/model/theme/accent-color'

/** Theme and viewer pictures share one column width. In a wide panel the ten themes fill two rows. */
const previewGridClassName =
  'grid-cols-2 @min-[48rem]/settings-panel:grid-cols-4 @min-[64rem]/settings-panel:grid-cols-5'

/** Keeps the shape of a page when the columns are wide. */
const previewClassName = '@min-[88rem]/settings-panel:h-34'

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

/** The stored theme, which is only known in the browser. */
const useChosenTheme = () => {
  const { theme } = useTheme()
  const hydrated = useHydrated()
  return hydrated ? appThemeOptions.find(option => option.value === theme)?.value : undefined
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
  const tUi = useTranslations('ui')
  const chosenTheme = useChosenTheme()
  return (
    <SettingsSection title={t('appearance.title')}>
      <ThemeField
        accentColor={accentColor}
        loading={loading}
      />
      <AccentColorPicker
        value={accentColor}
        setByTheme={chosenTheme && themeAccent(chosenTheme) ? tUi(`theme.${chosenTheme}`) : undefined}
        loading={loading}
        onChange={onAccentColorChange}
      />
    </SettingsSection>
  )
}

const ThemeField = ({ accentColor, loading }: { accentColor: AccentColor; loading: boolean }) => {
  const chosenTheme = useChosenTheme()
  const setTheme = useThemeTransition()
  const hydrated = useHydrated()
  const t = useTranslations('settingsGeneral')
  const tUi = useTranslations('ui')
  return (
    <PickerBlock
      label={t('appearance.theme.label')}
      description={t('appearance.theme.description')}
    >
      {({ labelId, descriptionId }) => {
        const options = appThemeOptions.map(({ value }) => ({
          value,
          title: tUi(`theme.${value}`),
          preview: (
            <ThemePreview
              theme={value}
              accentColor={accentColor}
            />
          )
        }))
        return loading ? (
          <ChoiceTilesPlaceholder
            options={options}
            className={previewGridClassName}
            previewClassName={previewClassName}
          />
        ) : (
          <ChoiceTiles
            aria-labelledby={labelId}
            aria-describedby={descriptionId}
            value={chosenTheme ?? ''}
            disabled={!hydrated}
            onValueChange={setTheme}
            options={options}
            className={previewGridClassName}
            previewClassName={previewClassName}
          />
        )
      }}
    </PickerBlock>
  )
}

export const ViewerSettings = ({ loading = false }: { loading?: boolean }) => {
  const { placement, setPlacement } = useViewerPlacement()
  const t = useTranslations('settingsGeneral')
  const options = viewerPlacementOptions.map(({ value }) => ({
    value,
    title: t(`appearance.viewerPlacement.options.${value}`),
    preview: <ViewerLayoutPreview placement={value} />
  }))
  return (
    <SettingsSection title={t('viewer.title')}>
      <PickerBlock
        label={t('appearance.viewerPlacement.label')}
        description={t('appearance.viewerPlacement.description')}
      >
        {({ labelId, descriptionId }) => (
          <>
            {loading ? (
              <ChoiceTilesPlaceholder
                options={options}
                className={previewGridClassName}
                previewClassName={previewClassName}
              />
            ) : (
              <ChoiceTiles
                aria-labelledby={labelId}
                aria-describedby={descriptionId}
                value={placement}
                onValueChange={setPlacement}
                options={options}
                className={previewGridClassName}
                previewClassName={previewClassName}
              />
            )}
            <p className='text-xs leading-relaxed text-foreground-muted touch:text-sm/5'>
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
    <SettingsSection title={tCommon('language.label')}>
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
