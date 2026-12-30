import { getApplicationPageMetadata } from '@/features/applications/pages/shared/application-page-data.server'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import { PageTop } from '@/shared/ui/page/page-top'

export const generateMetadata = async ({ params }: { params: Promise<{ slug: string }> }) => ({
  ...(await pageMetadata('/machines/android/[slug]')()),
  ...(await getApplicationPageMetadata((await params).slug))
})

/** The layout shows this section. */
export default function DevicePage() {
  return <PageTop />
}
