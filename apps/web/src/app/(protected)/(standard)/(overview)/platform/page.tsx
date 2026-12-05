import { OverviewCreationActions } from '@/features/platform/pages/platform-overview/creation-actions'
import { PlatformOverviewPageEntry } from '@/features/platform/pages/platform-overview/page-entry'

export default function OverviewPage() {
  return <PlatformOverviewPageEntry creationActions={<OverviewCreationActions />} />
}
