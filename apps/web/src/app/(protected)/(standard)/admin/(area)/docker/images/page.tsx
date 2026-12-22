import { RuntimeImagesPageEntry } from '@/features/platform/pages/runtime-images/page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import type { PlatformGridSearchParams } from '@/shared/model/platform/platform-grid-search'

export const generateMetadata = pageMetadata('/admin/docker/images')

export default function RuntimeImagesPage({ searchParams }: { searchParams?: Promise<PlatformGridSearchParams> }) {
  return <RuntimeImagesPageEntry searchParams={searchParams} />
}
