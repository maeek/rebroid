import { PlatformServicesPage } from '@/features/platform/services/services-page'
import { streamed } from '@/server/streamed'
import { loadPlatformServicesPageData } from './page-data.server'

export const PlatformServicesPageEntry = async () => (
  <PlatformServicesPage source={await streamed(loadPlatformServicesPageData())} />
)
