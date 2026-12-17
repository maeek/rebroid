import type { ReactNode } from 'react'
import type { ServiceId } from './service-definitions'
import type { BadgeTone } from '@/components/ui/badge'

export type ServiceRow = {
  id: ServiceId | 'display' | 'orchestrator' | 'docker' | `libvirt:${string}`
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
  href: string
}
