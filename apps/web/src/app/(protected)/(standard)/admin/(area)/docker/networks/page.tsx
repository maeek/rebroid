import { RuntimeNetworksPageEntry } from '@/features/platform/pages/runtime-networks/page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import type { PlatformGridSearchParams } from '@/shared/model/platform/platform-grid-search'

export const generateMetadata = pageMetadata('/admin/docker/networks')

export default function RuntimeNetworksPage({ searchParams }: { searchParams?: Promise<PlatformGridSearchParams> }) {
  return <RuntimeNetworksPageEntry searchParams={searchParams} />
}
