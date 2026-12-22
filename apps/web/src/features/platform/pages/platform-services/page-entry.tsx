import { PlatformServicesPage } from '@/features/platform/services/services-page'
import { loadPlatformServicesPageData } from './page-data.server'

export const PlatformServicesPageEntry = async () => <PlatformServicesPage {...await loadPlatformServicesPageData()} />
