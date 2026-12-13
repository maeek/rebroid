import { RuntimeVolumeDetailPageEntry } from '@/features/platform/pages/runtime-volume-detail/page-entry'

export default function RuntimeVolumeDetailPage({
  params,
  searchParams
}: {
  params: Promise<{ name: string }>
  searchParams: Promise<{ view?: string | string[] }>
}) {
  return (
    <RuntimeVolumeDetailPageEntry
      params={params}
      searchParams={searchParams}
    />
  )
}
