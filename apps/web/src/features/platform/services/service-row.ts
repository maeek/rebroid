import type { ReactNode } from 'react'
import type { ServiceId } from './service-definitions'
import type { BadgeTone } from '@/components/ui/badge'

export type ServiceRow = {
  id: ServiceId | 'display' | 'orchestrator' | 'docker'
  title: string
  description: string
  icon: ReactNode
  endpoint: string | null
  containerId?: string
  timeoutMs: number | null
  settingsSummary: string
  state: {
    label: string
    tone: BadgeTone
    description?: string
  }
  href: string
}
