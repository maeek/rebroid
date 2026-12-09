import type { ReactNode } from 'react'
import { SystemResourcesContent } from './system-resources-content'

export const SystemResourcesSkeleton = ({ children }: { children?: ReactNode }) => (
  <SystemResourcesContent loading>{children}</SystemResourcesContent>
)
