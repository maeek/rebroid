import { SetupSettingsPageEntry } from '@/features/auth/pages/setup-settings/page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/setup/settings')

export default function SetupSettingsPage() {
  return <SetupSettingsPageEntry />
}
