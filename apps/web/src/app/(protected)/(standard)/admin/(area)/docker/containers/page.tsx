import { RuntimeContainersPageEntry } from '@/features/platform/pages/runtime-containers/page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import type { PlatformGridSearchParams } from '@/shared/model/platform/platform-grid-search'

export const generateMetadata = pageMetadata('/admin/docker/containers')

export default function RuntimeContainersPage({ searchParams }: { searchParams?: Promise<PlatformGridSearchParams> }) {
  return <RuntimeContainersPageEntry searchParams={searchParams} />
}
