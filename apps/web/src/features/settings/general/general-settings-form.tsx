'use client'

import { useCallback, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { useValueChange } from '@/hooks/use-value-change'
import { keepCurrentLocaleAction, updateCurrentLocaleAction } from '@/server/users/actions/locale-actions'
import { updateCurrentAccentColorAction } from '@/server/users/actions/update-current-accent-color-action'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { useAccentColorPreference } from '@/shared/model/theme/use-accent-color'
import { SettingsSections } from '@/shared/ui/settings/settings-layout'
import { AppearanceSettings, LanguageSettings, ViewerSettings } from './general-settings-fields'
import { GeneralSettingsLayout } from './general-settings-layout'
import { ProfilePhotoSettings } from './profile-photo-settings'
import type { Locale, LocaleSource } from '@/i18n/locales'
import type { AccentColor } from '@/shared/model/theme/accent-color'

type PersonalSettings = {
  name: string
  avatarDataUrl: string | null
  accentColor: AccentColor
  locale: Locale
  localeSource: LocaleSource
  canEditAvatar: boolean
}

/** Saves the language as soon as it is chosen, then refreshes so the whole page renders in it. */
const useLanguagePreference = (savedLocale: Locale, localeSource: LocaleSource) => {
  const router = useRouter()
  const t = useTranslations('settingsGeneral')
  const failureText = useFailureText()
  const [locale, setLocale] = useState(savedLocale)
  const [saving, setSaving] = useState(false)
  useValueChange([savedLocale], () => setLocale(savedLocale))

  const changeLocale = async (nextLocale: Locale) => {
    const sameLocale = nextLocale === locale
    // Keeping the current language still settles the browser suggestion until the user has chosen one.
    if (saving || (sameLocale && localeSource === 'user')) return
    const previousLocale = locale
    setLocale(nextLocale)
    setSaving(true)
    try {
      unwrapActionResult(sameLocale ? await keepCurrentLocaleAction() : await updateCurrentLocaleAction(nextLocale))
      router.refresh()
    } catch (error) {
      setLocale(previousLocale)
      toast({ title: t('language.saveFailed'), ...failureText.toastFields(error), variant: 'danger' })
    } finally {
      setSaving(false)
    }
  }

  return { locale, saving, changeLocale }
}

export const GeneralSettingsForm = ({ user }: { user: PersonalSettings }) => {
  const t = useTranslations('settingsGeneral')
  const failureText = useFailureText()
  const router = useRouter()
  const saveAccentColor = useCallback(async (nextAccentColor: AccentColor) => {
    unwrapActionResult(await updateCurrentAccentColorAction(nextAccentColor))
  }, [])
  const { accentColor, setAccentColor } = useAccentColorPreference({
    initialAccentColor: user.accentColor,
    saveAccentColor,
    onSaveError: error =>
      toast({
        title: t('appearance.accent.saveFailed'),
        ...failureText.toastFields(error),
        variant: 'danger'
      })
  })
  const language = useLanguagePreference(user.locale, user.localeSource)

  return (
    <GeneralSettingsContent
      user={user}
      accentColor={accentColor}
      onAccentColorChange={setAccentColor}
      locale={language.locale}
      onLocaleChange={nextLocale => void language.changeLocale(nextLocale)}
      localeSaving={language.saving}
      onAvatarSaved={() => router.refresh()}
    />
  )
}

export const GeneralSettingsContent = ({
  user,
  accentColor,
  onAccentColorChange,
  locale,
  onLocaleChange,
  localeSaving = false,
  onAvatarSaved,
  loading = false
}: {
  user: Omit<PersonalSettings, 'accentColor' | 'locale' | 'localeSource'>
  accentColor: AccentColor
  onAccentColorChange: (accentColor: AccentColor) => void
  locale: Locale
  onLocaleChange: (locale: Locale) => void
  localeSaving?: boolean
  onAvatarSaved: () => void
  loading?: boolean
}) => (
  <GeneralSettingsLayout>
    <SettingsSections>
      <AppearanceSettings
        accentColor={accentColor}
        onAccentColorChange={onAccentColorChange}
        loading={loading}
      />
      <ViewerSettings loading={loading} />
      <LanguageSettings
        locale={locale}
        onLocaleChange={onLocaleChange}
        disabled={loading || localeSaving}
      />
      <ProfilePhotoSettings
        name={user.name}
        avatar={user.avatarDataUrl}
        editable={user.canEditAvatar}
        onSaved={onAvatarSaved}
        loading={loading}
      />
    </SettingsSections>
  </GeneralSettingsLayout>
)
