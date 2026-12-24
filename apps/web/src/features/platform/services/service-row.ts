import type { ReactNode } from 'react'
import type { ServiceId } from './service-definitions'
import type { BadgeTone } from '@/components/ui/badge'
import type { Route } from 'next'

export type ServiceRow = {
  id: ServiceId | 'display' | 'orchestrator' | 'docker' | 'stream-relay' | `libvirt:${string}`
  title: string
  description: string
  icon: ReactNode
  endpoint: string | null
  containerId?: string
  timeoutMs: number | null
  settingsSummary: string
  state: {
    /** The health status, or `unknown` when it could not be checked. */
    status: string
    label: string
    tone: BadgeTone
    description?: string
  }
  href: Route
}
