import type { ComponentProps } from 'react'
import { IconChevronDown, IconRefresh } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { controlSurfaceClassName } from '@/components/ui/surface'
import { useRefreshAction } from '@/hooks/use-refresh-action'
import { cn } from '@/lib/utils'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { AiHealthIcon, aiHealthStatus } from './ai-health-indicator'
import { useAiModelLabels } from './use-ai-model-labels'
import type { AutomationAiModelCatalogProvider, AutomationAiProviderHealth } from '@/shared/contracts/ai-provider'

type CatalogModel = AutomationAiModelCatalogProvider['models'][number]

export const AiModelPickerReadonlyChip = ({
  health,
  isCheckingHealth,
  selectedModel,
  selectedProvider
}: {
  health?: AutomationAiProviderHealth | null
  isCheckingHealth?: boolean
  selectedModel?: CatalogModel
  selectedProvider?: AutomationAiModelCatalogProvider
}) => {
  const labels = useAiModelLabels()
  return (
    <div
      className={cn(
        'inline-flex h-8 min-w-0 max-w-full items-center justify-start gap-2 rounded-control px-2.5 text-sm font-medium',
        controlSurfaceClassName
      )}
    >
      <span className='min-w-0 truncate text-xs font-medium'>{labels.modelName(selectedModel)}</span>
      {selectedProvider ? (
        <span className='shrink-0 text-xs text-foreground-muted'>{labels.providerKind(selectedProvider.kind)}</span>
      ) : null}
      {(health && health.status !== 'ok') || isCheckingHealth ? (
        <AiHealthIcon
          health={health ?? null}
          isChecking={Boolean(isCheckingHealth)}
          className='size-3.5'
        />
      ) : null}
    </div>
  )
}

export const AiModelPickerTrigger = ({
  health,
  isCheckingHealth,
  selectedModel,
  className,
  ...props
}: {
  health?: AutomationAiProviderHealth | null
  isCheckingHealth?: boolean
  selectedModel?: CatalogModel
} & ComponentProps<'button'>) => {
  const t = useTranslations('sharedUi.aiModel')
  const labels = useAiModelLabels()
  return (
    <Button
      type='button'
      size='sm'
      variant='ghost'
      aria-label={t('agentSettings', { model: labels.modelName(selectedModel) })}
      {...props}
      className={cn('min-w-0 max-w-full justify-start gap-1.5 text-foreground-muted hover:text-foreground', className)}
    >
      <span className='min-w-0 truncate text-xs font-medium'>{labels.modelName(selectedModel)}</span>
      {(health && health.status !== 'ok') || isCheckingHealth ? (
        <AiHealthIcon
          health={health ?? null}
          isChecking={Boolean(isCheckingHealth)}
          className='size-3.5'
        />
      ) : null}
      <IconChevronDown className='size-3.5 shrink-0 opacity-60' />
    </Button>
  )
}

export const AiModelPickerHealthFooter = ({
  health,
  isCheckingHealth,
  label,
  onRecheckHealth,
  selectedModel
}: {
  health?: AutomationAiProviderHealth | null
  isCheckingHealth?: boolean
  label?: string
  onRecheckHealth?: () => Promise<boolean | void>
  selectedModel?: CatalogModel
}) => {
  const t = useTranslations('sharedUi.aiModel')
  const healthT = useTranslations('sharedUi.aiHealth')
  const { refreshing, refresh, refreshResult } = useRefreshAction(async () => onRecheckHealth?.())
  if (!onRecheckHealth || !selectedModel) return null
  if (!health && !isCheckingHealth) {
    return (
      <Button
        type='button'
        variant='ghost'
        size='sm'
        className='w-fit gap-2 px-0 text-foreground-muted'
        onClick={() => void refresh()}
      >
        <IconRefresh
          aria-hidden
          className='size-3.5'
        />
        {t('checkConnection')}
      </Button>
    )
  }

  return (
    <div
      className='flex min-w-0 items-center gap-2 px-2 text-xs text-foreground-muted'
      role='status'
    >
      <AiHealthIcon
        health={health ?? null}
        isChecking={Boolean(isCheckingHealth)}
        className='size-3.5 shrink-0'
      />
      <span
        className='min-w-0 flex-1 break-words'
        title={health?.message}
      >
        {health?.status === 'error' && !isCheckingHealth
          ? health.message
          : t('healthLine', {
              label: label ?? t('connection'),
              status: healthT(aiHealthStatus(health ?? null, Boolean(isCheckingHealth)))
            })}
      </span>
      <PlatformPageRefreshButton
        label={t('recheck')}
        variant='ghost'
        size='icon-sm'
        isRefreshing={refreshing || isCheckingHealth}
        refreshResult={refreshResult}
        onRefresh={() => void refresh()}
      />
    </div>
  )
}
