'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { Textarea } from '@/components/ui/textarea'
import { useVisibilityAwareInterval } from '@/hooks/use-visibility-aware-interval'
import type { ConsoleClipboardReason, ConsoleClipboardState } from './console-session'

export type ConsoleClipboardInfo = {
  state: ConsoleClipboardState
  reason: ConsoleClipboardReason | null
}

/** The guest's agent can connect at any time and nothing announces it, so an open panel asks again this often. */
const refreshIntervalMs = 5_000

/** Why the clipboard cannot be used right now, or null when it can. */
const consoleClipboardBlock = (
  info: ConsoleClipboardInfo,
  capability: boolean
): 'permission' | 'agent-disconnected' | ConsoleClipboardReason | 'unavailable' | null => {
  if (!capability) return 'permission'
  if (info.state === 'agent-connected') return null
  if (info.state === 'agent-disconnected') return 'agent-disconnected'
  return info.reason ?? 'unavailable'
}

/**
 * The clipboard panel: a textarea to send to the guest and the last text the guest sent. It is the only way between
 * the two clipboards, so it works the same in every browser.
 */
export const ConsoleClipboardPanel = ({
  info,
  capability,
  canSend,
  received,
  onSend,
  onRefresh
}: {
  info: ConsoleClipboardInfo
  capability: boolean
  /** Sending needs control: noVNC drops pasted text in a view-only console. */
  canSend: boolean
  received: string | null
  onSend: (text: string) => void
  /** Reads `info` again. */
  onRefresh?: () => Promise<unknown>
}) => {
  const t = useTranslations('virtualMachines.console.clipboard')
  const [text, setText] = useState('')
  const block = consoleClipboardBlock(info, capability)
  useVisibilityAwareInterval({
    enabled: capability && onRefresh !== undefined,
    immediate: true,
    intervalMs: refreshIntervalMs,
    task: async () => {
      await onRefresh?.()
    }
  })

  if (block) return <p className='text-sm text-foreground-muted'>{t(`block.${block}`)}</p>

  return (
    <div className='grid gap-3'>
      <div className='grid gap-1.5'>
        <label
          htmlFor='console-clipboard-send'
          className='text-sm font-medium'
        >
          {t('sendLabel')}
        </label>
        <Textarea
          id='console-clipboard-send'
          value={text}
          rows={3}
          disabled={!canSend}
          onChange={event => setText(event.target.value)}
        />
        <div className='flex items-center justify-between gap-2'>
          <span className='text-xs text-foreground-muted'>{canSend ? null : t('needsControl')}</span>
          <Button
            type='button'
            size='sm'
            disabled={!canSend || text.length === 0}
            onClick={() => onSend(text)}
          >
            {t('send')}
          </Button>
        </div>
      </div>
      <div className='grid gap-1.5'>
        <div className='flex min-h-8 items-center justify-between gap-2'>
          <span className='text-sm font-medium'>{t('receivedLabel')}</span>
          {received === null ? null : (
            <CopyButton
              iconOnly
              value={received}
            />
          )}
        </div>
        {received === null ? (
          <p className='text-sm text-foreground-muted'>{t('receivedNone')}</p>
        ) : (
          <pre
            data-slot='console-clipboard-received'
            className='max-h-40 overflow-auto rounded-control bg-surface-band p-2 text-xs whitespace-pre-wrap [overflow-wrap:anywhere]'
          >
            {received}
          </pre>
        )}
      </div>
    </div>
  )
}
