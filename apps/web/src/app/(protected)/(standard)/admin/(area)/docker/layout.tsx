import type { ReactNode } from 'react'
import { requireFeature } from '@/server/orchestrator/features'

export default async function DockerLayout({ children }: { children: ReactNode }) {
  // Every page here manages the Docker engine: containers, images, builds, networks and volumes.
  await requireFeature('feature.docker')

  return children
}
