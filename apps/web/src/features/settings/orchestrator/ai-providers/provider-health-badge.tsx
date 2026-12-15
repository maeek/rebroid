'use client'

import { IconRefresh } from '@tabler/icons-react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { MutationButton } from '@/components/ui/mutation-button'
import { Skeleton } from '@/components/ui/skeleton'
import { Surface, type SurfaceTone } from '@/components/ui/surface'
import { useFailureText, type FailureText } from '@/hooks/use-failure-text'
import { cn } from '@/lib/utils'
import { AiHealthBadge } from '@/shared/ui/ai/ai-health-indicator'
import type { AutomationAiProvider, AutomationAiProviderHealth } from '@/shared/contracts/ai-provider'
import styles from '@/shared/ui/data-grid/data-grid-table.module.css'

const healthTone = (health: AutomationAiProviderHealth | null): SurfaceTone => {
  if (health?.status === 'ok') return 'success'
  if (health?.status === 'error') return 'danger'
  return 'neutral'
}

const healthMessage = (
  health: AutomationAiProviderHealth | null,
  isChecking: boolean,
  t: (key: 'checking' | 'notChecked') => string
) => {
  if (isChecking && !health) return t('checking')
  if (health?.message) return health.message
  return t('notChecked')
}

const healthQueryKey = (provider: AutomationAiProvider, modelId?: string) =>
  [
    'ai-provider-health',
    provider.id,
    provider.baseUrl,
    provider.protocol,
    provider.serverFlavor,
    provider.enabled,
    modelId ?? null,
    JSON.stringify(provider.models)
  ] as const

const readProviderHealth = async (
  failureText: FailureText,
  fallback: string,
  providerId: string,
  modelId?: string
): Promise<AutomationAiProviderHealth> => {
  try {
    const { checkAutomationAiProviderHealthAction } = await import('@/server/orchestrator/settings/actions')
    return await checkAutomationAiProviderHealthAction(providerId, modelId)
  } catch (error) {
    return {
      providerId,
      ...(modelId ? { modelId } : {}),
      status: 'error',
      message: failureText.message(error, fallback),
      checkedAt: new Date().toISOString()
    }
  }
}

/** A health check reaches the provider, so a result stays fresh for a few minutes and is only refreshed on request. */
const healthStaleTimeMs = 5 * 60 * 1000

const useProviderHealth = (provider: AutomationAiProvider, selectedModelId?: string, autoCheck = false) => {
  const failureText = useFailureText()
  const t = useTranslations('settingsOrchestrator.ai.health')
  const query = useQuery({
    queryKey: healthQueryKey(provider, selectedModelId),
    queryFn: () => readProviderHealth(failureText, t('checkFailed'), provider.id, selectedModelId),
    enabled: autoCheck,
    staleTime: healthStaleTimeMs,
    gcTime: healthStaleTimeMs,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false
  })
  const { refetch } = query
  const manualCheck = useMutation({ mutationFn: () => refetch({ cancelRefetch: false }) })

  return {
    checkHealth: () => manualCheck.mutate(),
    health: query.data ?? null,
    isChecking: query.isFetching,
    isManualChecking: manualCheck.isPending
  }
}

export const ProviderHealthBadge = ({
  provider,
  modelId,
  compact,
  disabled = false,
  autoCheck = false
}: {
  provider: AutomationAiProvider
  modelId?: string
  compact?: boolean
  disabled?: boolean
  autoCheck?: boolean
}) => {
  const selectedModelId =
    modelId ??
    provider.models.find(model => model.enabled && model.defaultFor.length > 0)?.id ??
    provider.models.find(model => model.enabled)?.id
  const { checkHealth, health, isChecking, isManualChecking } = useProviderHealth(provider, selectedModelId, autoCheck)
  const t = useTranslations('settingsOrchestrator.ai.health')

  return (
    <div className={cn('flex min-w-0 items-center gap-2', compact && 'text-xs')}>
      <AiHealthBadge
        health={health}
        isChecking={isChecking && !health}
      />
      {compact ? null : (
        <Button
          type='button'
          variant='ghost'
          size='icon-md'
          className={cn('size-7 shrink-0', styles.settingsIconAction)}
          disabled={disabled || isManualChecking}
          aria-label={t('check')}
          onClick={checkHealth}
        >
          <IconRefresh
            className={cn('size-4', isManualChecking && 'animate-spin')}
            data-testid='provider-health-refresh-icon'
          />
        </Button>
      )}
    </div>
  )
}

export const ProviderHealthBanner = ({
  provider,
  disabled = false,
  autoCheck = false
}: {
  provider: AutomationAiProvider
  disabled?: boolean
  autoCheck?: boolean
}) => {
  const selectedModelId =
    provider.models.find(model => model.enabled && model.defaultFor.length > 0)?.id ??
    provider.models.find(model => model.enabled)?.id
  const { checkHealth, health, isChecking, isManualChecking } = useProviderHealth(provider, selectedModelId, autoCheck)

  return (
    <ProviderHealthBannerContent
      health={health}
      isChecking={isChecking}
      isManualChecking={isManualChecking}
      disabled={disabled}
      onCheck={checkHealth}
    />
  )
}

export const ProviderHealthBannerContent = ({
  health = null,
  isChecking = false,
  isManualChecking = false,
  disabled = false,
  onCheck,
  loading = false
}: {
  health?: AutomationAiProviderHealth | null
  isChecking?: boolean
  isManualChecking?: boolean
  disabled?: boolean
  onCheck?: () => void
  loading?: boolean
}) => {
  const t = useTranslations('settingsOrchestrator.ai.health')
  return (
    <Surface
      level='band'
      tone={loading ? 'neutral' : healthTone(health)}
      className='flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3'
    >
      <div className='flex min-w-0 flex-wrap items-center gap-3'>
        {loading ? (
          <Skeleton className='h-5.5 w-16' />
        ) : (
          <AiHealthBadge
            health={health}
            isChecking={isChecking && !health}
          />
        )}
        <span className='min-w-0 break-words text-sm text-foreground-muted'>
          {loading ? (
            <Skeleton
              as='span'
              className='block h-5 w-40 max-w-full'
            />
          ) : (
            healthMessage(health, isChecking, t)
          )}
        </span>
      </div>
      <MutationButton
        type='button'
        variant='secondary'
        pending={isManualChecking}
        pendingLabel={t('checkPending')}
        disabled={disabled || loading}
        aria-label={t('check')}
        onClick={onCheck}
      >
        <IconRefresh className='size-4' /> {t('checkConnection')}
      </MutationButton>
    </Surface>
  )
}
