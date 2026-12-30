'use client'

import { CastingSettingsPageClient } from '../../casting-settings-page-client'

export const CastingPageLoading = () => (
  <CastingSettingsPageClient
    initialHealth={{ status: 'offline', ok: false, message: '' }}
    applications={[]}
    owners={[]}
    loading
  />
)
