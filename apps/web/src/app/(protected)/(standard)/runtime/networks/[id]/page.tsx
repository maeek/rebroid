import { RuntimeNetworkDetailPageEntry } from '@/features/platform/pages/runtime-network-detail/page-entry'

export default function RuntimeNetworkDetailPage({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ view?: string | string[] }>
}) {
  return (
    <RuntimeNetworkDetailPageEntry
      params={params}
      searchParams={searchParams}
    />
  )
}
