import { LoggingPageClient } from './page-client'

export const LoggingPageSkeleton = () => (
  <LoggingPageClient
    initialSettings={{ startupLevel: 'info', services: [] }}
    loading
  />
)
