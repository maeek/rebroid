'use client'

import { useState } from 'react'
import { IconCheck, IconRotate, IconX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { OperationProgress } from '@/components/ui/operation-progress'
import { Section } from '@/components/ui/section'
import { StateTransition } from '@/components/ui/state-transition'
import { useValueChange } from '@/hooks/use-value-change'
import { cn } from '@/lib/utils'
import { isUploadActive, type FileUploadItem } from './use-file-uploads'

type UploadsTranslator = ReturnType<typeof useTranslations<'sharedUi.fileBrowser.uploads'>>

const uploadStatusLabel = (t: UploadsTranslator, item: FileUploadItem) => {
  if (item.status === 'uploading') {
    return item.progress >= 100 ? t('status.processing') : t('status.progress', { value: item.progress / 100 })
  }
  // A source may give the file another name when its own is taken.
  if (item.status === 'completed' && item.name && item.name !== item.file.name)
    return t('status.renamed', { name: item.name })
  return t(`status.${item.status}`)
}

export const FileUploadQueue = ({
  activeCount,
  items,
  onCancel,
  onDismiss,
  onRetry
}: {
  activeCount: number
  items: FileUploadItem[]
  onCancel: (id: string) => void
  onDismiss: (id: string) => void
  onRetry: (id: string, overwrite?: boolean) => void
}) => {
  const t = useTranslations('sharedUi.fileBrowser.uploads')
  const [expanded, setExpanded] = useState(true)

  useValueChange([items], () => {
    if (items.some(item => item.status === 'conflict' || item.status === 'failed')) setExpanded(true)
  })

  if (items.length === 0) return null

  return (
    <Section
      surface='panel'
      title={t('title')}
      summary={activeCount > 0 ? t('active', { count: activeCount }) : undefined}
      headingLevel={3}
      headingSpacing='compact'
      collapsible
      open={expanded}
      onOpenChange={setExpanded}
      className='sticky bottom-0 z-20'
    >
      <ul
        className='scrollbar-thin max-h-56 min-w-0 divide-y divide-surface-border/60 overflow-y-auto transform-gpu'
        aria-live='polite'
      >
        {items.map(item => (
          <li
            key={item.id}
            className='grid min-w-0 gap-2 py-2 first:pt-0 last:pb-0'
          >
            <div className='flex min-w-0 items-center gap-3'>
              <span className='min-w-0 flex-1'>
                <span className='block wrap-anywhere text-sm font-medium'>{item.file.name}</span>
                <span
                  className={cn('block text-xs text-foreground-muted', {
                    'text-danger': item.status === 'failed',
                    'text-warning': item.status === 'conflict'
                  })}
                >
                  <StateTransition
                    identity={item.id}
                    state={item.status}
                    className='flex'
                  >
                    {item.status === 'completed' ? (
                      <IconCheck
                        aria-hidden
                        className='size-3.5 shrink-0 text-success'
                      />
                    ) : null}
                    <span className='wrap-anywhere'>{item.error ?? uploadStatusLabel(t, item)}</span>
                  </StateTransition>
                </span>
              </span>
              {isUploadActive(item) ? (
                <Button
                  type='button'
                  size='icon-sm'
                  variant='ghost'
                  onClick={() => onCancel(item.id)}
                  aria-label={t('cancel', { name: item.file.name })}
                >
                  <IconX className='size-4' />
                </Button>
              ) : null}
              {item.status === 'failed' ? (
                <Button
                  type='button'
                  size='sm'
                  variant='outline'
                  onClick={() => onRetry(item.id)}
                >
                  <IconRotate className='size-4' />
                  {t('retry')}
                </Button>
              ) : null}
              {item.status === 'conflict' ? (
                <div className='flex items-center gap-1'>
                  <Button
                    type='button'
                    size='sm'
                    variant='outline'
                    onClick={() => onDismiss(item.id)}
                  >
                    {t('skip')}
                  </Button>
                  <Button
                    type='button'
                    size='sm'
                    onClick={() => onRetry(item.id, true)}
                  >
                    {t('replace')}
                  </Button>
                </div>
              ) : null}
              {item.status === 'completed' || item.status === 'canceled' ? (
                <Button
                  type='button'
                  size='icon-sm'
                  variant='ghost'
                  onClick={() => onDismiss(item.id)}
                  aria-label={t('dismiss', { name: item.file.name })}
                >
                  <IconX className='size-4' />
                </Button>
              ) : null}
            </div>
            {item.status === 'uploading' ? (
              <OperationProgress
                label={t('progressLabel', { name: item.file.name })}
                value={item.progress}
              />
            ) : null}
          </li>
        ))}
      </ul>
    </Section>
  )
}
