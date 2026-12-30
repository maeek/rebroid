import type { ServiceId } from './service-definitions'
import type { BadgeTone } from '@/components/ui/badge'
import type { NavigationIcon } from '@/shared/navigation/area'
import type { Route } from 'next'

export type ServiceRow = {
  id: ServiceId | 'display' | 'orchestrator' | 'docker' | 'stream-relay' | `libvirt:${string}`
  title: string
  description: string
  Icon: NavigationIcon
  /** Null where none is set, undefined until it is read. */
  endpoint: string | null | undefined
  containerId?: string
  timeoutMs: number | null
  settingsSummary: string
  /** Undefined until it is read. */
  state?: {
    /** The health status, or `unknown` when it could not be checked. */
    status: string
    label: string
    tone: BadgeTone
    description?: string
  }
  href: Route
}
