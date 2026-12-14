import { getApplicationPageMetadata } from '@/features/applications/pages/shared/application-page-data.server'

export { DisplayViewerPageEntry as default } from '@/features/applications/pages/display-viewer/page-entry'

export const generateMetadata = async ({ params }: { params: Promise<{ id: string }> }) =>
  getApplicationPageMetadata((await params).id)
