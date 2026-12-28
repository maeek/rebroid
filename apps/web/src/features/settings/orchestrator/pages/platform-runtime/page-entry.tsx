import { PlatformRuntimePageClient } from './page-client'
import { getPlatformRuntimePageData } from './page-data.server'

export default async function PlatformRuntimePageEntry() {
  const data = await getPlatformRuntimePageData()
  return <PlatformRuntimePageClient data={data} />
}
