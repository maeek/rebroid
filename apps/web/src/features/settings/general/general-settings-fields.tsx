'use client'

import { useTranslations } from 'next-intl'
import { useTheme } from 'next-themes'
import { FormField } from '@/components/ui/form-field'
import { Section } from '@/components/ui/section'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { appThemeOptions } from '@/components/ui/theme-toggle'
import { AccentColorPicker } from '@/features/settings/general/accent-color-picker'
import { useHydrated } from '@/hooks/use-hydrated'
import { viewerPlacementOptions } from '@/shared/model/settings/viewer-placement'
import { useViewerPlacement } from '@/shared/model/settings/viewer-placement-context'
import { useThemeTransition } from '@/shared/model/theme/use-theme-transition'
import { LanguageSelect } from '@/shared/ui/language/language-select'
import type { Locale } from '@/i18n/locales'
import type { AccentColor } from '@/shared/model/theme/accent-color'

export const AppearanceSettings = ({
  accentColor,
  onAccentColorChange,
  locale,
  onLocaleChange,
  localeSaving = false,
  loading = false
}: {
  accentColor: AccentColor
  onAccentColorChange: (color: AccentColor) => void
  locale: Locale
  onLocaleChange: (locale: Locale) => void
  localeSaving?: boolean
  loading?: boolean
}) => (
  <div
    id='appearance'
    className='scroll-mt-[calc(var(--console-top-inset)+1rem)]'
  >
    <Section
      surface='plain'
      title='Appearance'
    >
      <div className='grid gap-x-form-column gap-y-4 sm:grid-cols-2'>
        <ThemeField loading={loading} />
        <ViewerPlacementField loading={loading} />
        <LanguageField
          locale={locale}
          onLocaleChange={onLocaleChange}
          disabled={loading || localeSaving}
        />
      </div>
      <AccentColorPicker
        value={accentColor}
        loading={loading}
        onChange={onAccentColorChange}
      />
    </Section>
  </div>
)

const ThemeField = ({ loading }: { loading: boolean }) => {
  const { theme } = useTheme()
  const setTheme = useThemeTransition()
  const hydrated = useHydrated()
  return (
    <FormField
      label='Theme'
      description='Applies immediately in this browser.'
      layout='vertical'
    >
      <Select
        value={hydrated ? (theme ?? '') : ''}
        onValueChange={setTheme}
        disabled={loading || !hydrated}
      >
        <SelectTrigger className='w-full'>
          <SelectValue placeholder='Select theme' />
        </SelectTrigger>
        <SelectContent>
          {appThemeOptions.map(({ value, label }) => (
            <SelectItem
              key={value}
              value={value}
            >
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FormField>
  )
}

const ViewerPlacementField = ({ loading }: { loading: boolean }) => {
  const { placement, setPlacement } = useViewerPlacement()
  return (
    <FormField
      label='Viewer layout'
      description='Choose where the viewer appears on wide screens. On narrow screens it sits above the page content.'
      layout='vertical'
    >
      <Select
        value={placement}
        onValueChange={setPlacement}
        disabled={loading}
      >
        <SelectTrigger className='w-full'>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {viewerPlacementOptions.map(({ value, label }) => (
            <SelectItem
              key={value}
              value={value}
            >
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FormField>
  )
}

const LanguageField = ({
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
    <FormField
      label={tCommon('language.label')}
      description={t('language.description')}
      layout='vertical'
    >
      <LanguageSelect
        value={locale}
        onValueChange={onLocaleChange}
        disabled={disabled}
      />
    </FormField>
  )
}
