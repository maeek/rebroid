import type { Route } from 'next'

interface PlatformOperationItem {
  id: string
  name: string
  impact: string
  href: Route
}

export interface PlatformOperationsSnapshot {
  collectedAt: string
  failedCount: number
  pendingCount: number
  runningCount: number
  deviceCount: number
  activeRunCount: number | null
  workflowCatalogAvailable: boolean
  activeRuns: PlatformOperationItem[]
}

export interface PlatformActivityItem {
  id: number
  action: string
  category: string
  title: string
  actor: string
  target: string | null
  outcome: 'success' | 'failure'
  createdAt: string
}
