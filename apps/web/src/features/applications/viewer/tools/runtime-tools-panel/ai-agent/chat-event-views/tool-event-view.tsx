import { IconAlertTriangle, IconCheck, IconLoader2, IconTool } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Disclosure, DisclosureSummary, DisclosureChevron } from '@/components/ui/disclosure'
import { AiToolDetails } from '@/features/applications/viewer/tools/runtime-tools-panel/ai-agent/ai-message'
import { cn } from '@/lib/utils'
import type { ToolTimelineItem } from '../ai-agent-chat-event-utils'

type ToolEventRowValue = {
  key: string
  value: string | number | boolean | null | undefined
  format?: 'inline' | 'pre'
}

const toolValueText = (value: ToolEventRowValue['value']) => {
  if (typeof value === 'string') return value
  if (value === null || value === undefined) return ''
  if (typeof value === 'object') return JSON.stringify(value) ?? String(value)
  return String(value)
}

type ToolStatus = ToolTimelineItem['status']

const toolStatusKey: Record<ToolStatus, 'failed' | 'completed' | 'using'> = {
  failed: 'failed',
  used: 'completed',
  using: 'using'
}

const toolStatusClassName: Record<ToolStatus, string> = {
  failed: 'border-danger/25 bg-danger/8 text-danger',
  used: 'border-success/25 bg-success/10 text-success',
  using: 'border-primary/20 bg-primary/8 text-primary'
}

const ToolStatusIcon = ({ status }: { status: ToolStatus }) => {
  if (status === 'failed') return <IconAlertTriangle className='size-4' />
  if (status === 'used') return <IconCheck className='size-4' />
  return <IconLoader2 className='size-4 motion-safe:animate-spin' />
}

export const ToolEventRow = ({ item }: { item: ToolEventRowValue }) => {
  const isPre = item.format === 'pre'
  const valueText = toolValueText(item.value)

  return (
    <div className='grid min-w-0 gap-0.5 sm:grid-cols-[8rem_minmax(0,1fr)] sm:gap-2'>
      <dt className='min-w-0 font-medium text-foreground-muted'>{item.key}</dt>
      {isPre ? (
        <dd className='min-w-0'>
          <pre className='max-h-72 overflow-auto whitespace-pre-wrap rounded-control bg-background/20 p-1 font-mono text-xs break-all text-foreground-muted/90'>
            {valueText}
          </pre>
        </dd>
      ) : (
        <dd className='min-w-0 overflow-hidden wrap-anywhere whitespace-pre-wrap'>{valueText}</dd>
      )}
    </div>
  )
}

export const ToolEventView = ({ item }: { item: ToolTimelineItem }) => {
  const t = useTranslations('viewer.ai.tool')
  const label = t(toolStatusKey[item.status])
  const hasArguments = item.arguments.length > 0
  const hasOutput = item.output.length > 0

  return (
    <div
      className={cn('overflow-hidden rounded-control bg-surface-editor', item.status === 'failed' ? 'bg-danger/5' : '')}
    >
      <Disclosure className='group'>
        <DisclosureSummary className='flex cursor-pointer list-none items-center gap-2.5 px-3 py-2.5 text-xs text-foreground-muted transition-colors hover:bg-foreground/3'>
          <span
            className={cn(
              'flex size-7 shrink-0 items-center justify-center rounded-panel border',
              toolStatusClassName[item.status]
            )}
          >
            <ToolStatusIcon status={item.status} />
          </span>
          <span className='grid min-w-0 flex-1 text-left'>
            <span className='font-medium text-foreground'>{label}</span>
            <span className='truncate font-mono text-xs'>{item.name}</span>
          </span>
          {hasArguments || hasOutput ? (
            <DisclosureChevron
              direction='down'
              className='size-3.5'
            />
          ) : (
            <IconTool className='size-3.5 opacity-50' />
          )}
        </DisclosureSummary>
        <div className='grid gap-2 px-3 pb-3'>
          {hasArguments ? (
            <div className='grid gap-1'>
              <span className='text-xs font-medium uppercase tracking-[0.12em] text-foreground-muted'>
                {t('input')}
              </span>
              <AiToolDetails>
                {item.arguments.map(argument => (
                  <ToolEventRow
                    key={argument.key}
                    item={argument}
                  />
                ))}
              </AiToolDetails>
            </div>
          ) : null}
          {hasOutput ? (
            <div className='grid gap-1'>
              <span className='text-xs font-medium uppercase tracking-[0.12em] text-foreground-muted'>
                {t('result')}
              </span>
              <AiToolDetails>
                {item.output.map(output => (
                  <ToolEventRow
                    key={output.key}
                    item={output}
                  />
                ))}
              </AiToolDetails>
            </div>
          ) : null}
        </div>
      </Disclosure>
      {item.error ? (
        <div className='wrap-anywhere border-t border-danger/15 px-3 py-2 text-xs text-danger/90'>{item.error}</div>
      ) : null}
    </div>
  )
}
