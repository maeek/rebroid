import type { ComponentProps } from 'react'
import { DisplayViewerPageEntry } from '@/features/applications/pages/display-viewer/page-entry'
import { getApplicationPageMetadata } from '@/features/applications/pages/shared/application-page-data.server'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = async ({ params }: { params: Promise<{ id: string }> }) => ({
  ...(await pageMetadata('/viewer/devices/[id]')()),
  ...(await getApplicationPageMetadata((await params).id))
})

export default async function DeviceViewerPage(props: ComponentProps<typeof DisplayViewerPageEntry>) {
  await requireFeature('feature.android')
  return <DisplayViewerPageEntry {...props} />
}
