import { IconCheck } from '@tabler/icons-react'
import { useFormatter, useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { OperationProgress } from '@/components/ui/operation-progress'
import { StateTransition } from '@/components/ui/state-transition'
import { isModelDownloadActive } from '@/shared/model/ai-model-download'
import type { AutomationAiProviderModelDownload } from '@/shared/contracts/ai-provider'

export const ProviderModelDownloadStatus = ({ download }: { download: AutomationAiProviderModelDownload }) => {
  const t = useTranslations('settingsOrchestrator.ai.download')
  const format = useFormatter()
  const isActive = isModelDownloadActive(download)
  const percent = typeof download.percent === 'number' ? download.percent : null
  let variant: 'success' | 'danger' | 'neutral' = 'neutral'
  let label = download.status === 'queued' ? t('queued') : t('downloading')
  if (download.status === 'completed') {
    variant = 'success'
    label = t('downloaded')
  }
  if (download.status === 'failed') {
    variant = 'danger'
    label = t('failed')
  }
  return (
    <div className='grid min-w-40 gap-1'>
      <div className='flex items-center gap-2'>
        <Badge variant={variant}>
          <StateTransition
            identity={download.id}
            state={download.status}
          >
            {download.status === 'completed' ? (
              <IconCheck
                aria-hidden
                className='size-3.5'
              />
            ) : null}
            {label}
          </StateTransition>
        </Badge>
        {percent !== null ? (
          <span className='text-xs text-foreground-muted'>{format.number(percent / 100, 'percent')}</span>
        ) : null}
      </div>
      <p className='line-clamp-2 text-xs text-foreground-muted'>{download.message}</p>
      <OperationProgress
        label={t('progress', { model: download.modelId })}
        value={percent}
        active={isActive}
      />
    </div>
  )
}
