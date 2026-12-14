import { Badge } from '@/components/ui/badge'
import { StatusDot } from '@/components/ui/status-dot'
import type { ChatTurnStatus } from '../ai-agent-chat-utils'

const runStatusBadgeVariant = (status: ChatTurnStatus) => {
  if (status === 'failed' || status === 'canceled') return 'danger'
  if (status === 'success') return 'success'
  return 'neutral'
}

export const ChatStatusBadge = ({
  status,
  blocked = false,
  children
}: {
  status: ChatTurnStatus
  blocked?: boolean
  children: string
}) => (
  <Badge
    variant={blocked ? 'warning' : runStatusBadgeVariant(status)}
    className='gap-1.5 border-0 px-2 py-0.5 font-medium capitalize shadow-none'
  >
    <StatusDot
      size='sm'
      pulse={!blocked && (status === 'running' || status === 'starting')}
      className='bg-current opacity-70'
    />
    <span aria-live='polite'>{children}</span>
  </Badge>
)
