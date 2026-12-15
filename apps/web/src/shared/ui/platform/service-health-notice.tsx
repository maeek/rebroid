import type { ReactNode } from 'react'
import { Notice, noticeToneFor } from '@/components/ui/notice'
import type { DisplayServiceHealth } from '@/shared/model/diagnostics/service-health'
import { useServiceHealthState } from './use-service-health-state'

export const ServiceHealthNotice = ({
  health,
  title,
  description,
  actions,
  requestId
}: {
  health?: DisplayServiceHealth
  title?: string
  description?: string
  actions?: ReactNode
  requestId?: string
}) => {
  const state = useServiceHealthState()(health)

  return (
    <Notice
      tone={noticeToneFor(state.tone)}
      title={title ?? state.label}
      description={description ?? state.description}
      actions={actions}
      requestId={requestId}
    />
  )
}
