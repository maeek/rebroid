'use client'

import { defaultAccentColor } from '@/shared/model/theme/accent-color'
import { GeneralSettingsContent } from '../../general-settings-form'

export const PreferencesGeneralPageSkeleton = () => (
  <GeneralSettingsContent
    user={{ name: '', avatarDataUrl: null, canEditAvatar: true }}
    accentColor={defaultAccentColor}
    onAccentColorChange={() => {}}
    onAvatarSaved={() => {}}
    loading
  />
)
