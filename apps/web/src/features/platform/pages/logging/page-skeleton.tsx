import { LoggingPageClient } from './page-client'

export const LoggingPageSkeleton = () => (
  <LoggingPageClient
    initialSettings={{ level: 'info', startupLevel: 'info' }}
    loading
  />
)
