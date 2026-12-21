import type { ReactNode } from 'react'
import { requireAdmin } from '@/server/auth/authorization'
import { requireFeature } from '@/server/orchestrator/features'

export default async function RuntimeLayout({ children }: { children: ReactNode }) {
  await requireAdmin()
  // Every page here manages the Docker engine: containers, images, builds, networks and volumes.
  await requireFeature('feature.docker')

  return children
}
