import { RuntimeImageDetailPageEntry } from '@/features/platform/pages/runtime-image-detail/page-entry'

export default function RuntimeImageDetailPage({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ view?: string | string[] }>
}) {
  return (
    <RuntimeImageDetailPageEntry
      params={params}
      searchParams={searchParams}
    />
  )
}
