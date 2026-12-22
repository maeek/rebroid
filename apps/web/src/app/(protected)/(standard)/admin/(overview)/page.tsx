import { PlatformOverviewPageEntry } from '@/features/platform/pages/platform-overview/page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin')

export default function OverviewPage() {
  return <PlatformOverviewPageEntry />
}
