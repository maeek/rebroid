import type { ComponentProps } from 'react'
import { DisplayViewerPageEntry } from '@/features/applications/pages/display-viewer/page-entry'
import { getApplicationPageMetadata } from '@/features/applications/pages/shared/application-page-data.server'
import { requireFeature } from '@/server/orchestrator/features'

export const generateMetadata = async ({ params }: { params: Promise<{ id: string }> }) =>
  getApplicationPageMetadata((await params).id)

export default async function DeviceViewerPage(props: ComponentProps<typeof DisplayViewerPageEntry>) {
  await requireFeature('feature.android')
  return <DisplayViewerPageEntry {...props} />
}
