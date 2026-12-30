import { pageMetadata } from '@/shared/navigation/page-metadata'
import { PageTop } from '@/shared/ui/page/page-top'

export const generateMetadata = pageMetadata('/machines/android/[slug]/configuration')

/** The layout shows this section. */
export default function DeviceConfigurationPage() {
  return <PageTop />
}
