import { RemoteDesktopSettingsPageEntry } from '@/features/platform/pages/remote-desktop-settings/page-entry'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/networking/remote-desktops')

export default async function RemoteDesktopSettingsPage() {
  await requireFeature('feature.remote-desktops')
  return <RemoteDesktopSettingsPageEntry />
}
