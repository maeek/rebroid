import { RuntimeVolumesPageEntry } from '@/features/platform/pages/runtime-volumes/page-entry'
import type { PlatformGridSearchParams } from '@/shared/model/platform/platform-grid-search'

export default function RuntimeVolumesPage({ searchParams }: { searchParams?: Promise<PlatformGridSearchParams> }) {
  return <RuntimeVolumesPageEntry searchParams={searchParams} />
}
