import { RemoteDesktopSettingsPageClient } from './page-client'

export const RemoteDesktopSettingsPageSkeleton = () => (
  <RemoteDesktopSettingsPageClient
    initialSettings={{ serverSshPort: null }}
    loading
  />
)
