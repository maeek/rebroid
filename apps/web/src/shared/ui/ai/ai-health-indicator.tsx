import { IconCircleCheck, IconCircleDashed, IconCircleX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import type { AutomationAiProviderHealth } from '@/shared/contracts/ai-provider'

/** The health state's message key in `sharedUi.aiHealth`. */
export const aiHealthStatus = (health: AutomationAiProviderHealth | null, isChecking: boolean) => {
  if (isChecking) return 'checking'
  if (!health) return 'unknown'
  if (health.status === 'ok') return 'online'
  if (health.status === 'disabled') return 'disabled'
  return 'error'
}

const aiHealthBadgeVariant = (health: AutomationAiProviderHealth | null) => {
  if (health?.status === 'ok') return 'success'
  if (health?.status === 'disabled') return 'neutral'
  if (health) return 'danger'
  return 'outline'
}

export const AiHealthIcon = ({
  health,
  isChecking,
  className
}: {
  health: AutomationAiProviderHealth | null
  isChecking: boolean
  className?: string
}) => {
  if (isChecking) {
    return <IconCircleDashed className={cn('size-4 animate-spin text-foreground-muted', className)} />
  }

  if (!health) {
    return <IconCircleDashed className={cn('size-4 text-foreground-muted', className)} />
  }

  if (health.status === 'ok') {
    return <IconCircleCheck className={cn('size-4 text-success', className)} />
  }

  return <IconCircleX className={cn('size-4 text-danger', className)} />
}

export const AiHealthBadge = ({
  health,
  isChecking,
  className
}: {
  health: AutomationAiProviderHealth | null
  isChecking: boolean
  className?: string
}) => {
  const t = useTranslations('sharedUi.aiHealth')
  return (
    <Badge
      variant={aiHealthBadgeVariant(health)}
      className={cn('capitalize', className)}
      title={health?.message}
    >
      {t(aiHealthStatus(health, isChecking))}
    </Badge>
  )
}
