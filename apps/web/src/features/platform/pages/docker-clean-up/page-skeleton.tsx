import { defaultDockerCleanUpSettings } from '@rebroid/core/contracts/docker-values'
import { DockerCleanUpPageClient } from './page-client'

export const DockerCleanUpPageSkeleton = () => (
  <DockerCleanUpPageClient
    initialSettings={defaultDockerCleanUpSettings}
    loading
  />
)
