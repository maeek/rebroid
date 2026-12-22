import { CustomRuntimeImageBuilderPageEntry } from '@/features/platform/pages/runtime-image-builder/custom-page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/docker/images/build/custom')

export default function CustomRuntimeImageBuildPage() {
  return <CustomRuntimeImageBuilderPageEntry />
}
