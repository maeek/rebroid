import { RuntimeVolumesPageEntry } from '@/features/platform/pages/runtime-volumes/page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import type { PlatformGridSearchParams } from '@/shared/model/platform/platform-grid-search'

export const generateMetadata = pageMetadata('/admin/docker/volumes')

export default function RuntimeVolumesPage({ searchParams }: { searchParams?: Promise<PlatformGridSearchParams> }) {
  return <RuntimeVolumesPageEntry searchParams={searchParams} />
}
