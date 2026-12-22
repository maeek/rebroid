import { UsageSetupPageEntry } from '@/features/auth/pages/usage-setup/page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/setup/usage')

export default function UsageSetupPage() {
  return <UsageSetupPageEntry />
}
