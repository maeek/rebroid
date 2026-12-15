'use client'

import { useLocale } from 'next-intl'
import { defaultAccentColor } from '@/shared/model/theme/accent-color'
import { GeneralSettingsContent } from '../../general-settings-form'

export const PreferencesGeneralPageSkeleton = () => (
  <GeneralSettingsContent
    user={{ name: '', avatarDataUrl: null, canEditAvatar: true }}
    accentColor={defaultAccentColor}
    onAccentColorChange={() => {}}
    locale={useLocale()}
    onLocaleChange={() => {}}
    onAvatarSaved={() => {}}
    loading
  />
)
