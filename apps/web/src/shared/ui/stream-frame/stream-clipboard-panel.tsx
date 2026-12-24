'use client'

import { useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { FormField } from '@/components/ui/form-field'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'

/**
 * Text for the container, and the last text it copied. That goes to the browser's clipboard with the button here. The
 * switches have the clipboards go either way by themselves.
 */
export const StreamClipboardPanel = ({
  received,
  rejected,
  copies,
  onCopies,
  sends,
  onSends,
  onSend
}: {
  received: string | null
  /** The last text sent was too large. */
  rejected: boolean
  copies: boolean
  onCopies: (on: boolean) => void
  /** Null where the browser cannot read its clipboard without a paste. */
  sends: boolean | null
  onSends: (on: boolean) => void
  onSend: (text: string) => void
}) => {
  const t = useTranslations('containerScreen.clipboard')
  const [text, setText] = useState('')
  const id = useId()

  return (
    <div className='grid gap-4'>
      <FormField
        layout='horizontal'
        label={t('copies')}
        description={t(copies ? 'copiesOn' : 'copiesOff')}
      >
        <Switch
          checked={copies}
          onCheckedChange={on => onCopies(on)}
          aria-label={t('copies')}
        />
      </FormField>
      {sends === null ? null : (
        <FormField
          layout='horizontal'
          label={t('sends')}
          description={t(sends ? 'sendsOn' : 'sendsOff')}
        >
          <Switch
            checked={sends}
            onCheckedChange={on => onSends(on)}
            aria-label={t('sends')}
          />
        </FormField>
      )}
      <div className='grid gap-1.5'>
        <label
          htmlFor={id}
          className='text-sm font-medium'
        >
          {t('sendLabel')}
        </label>
        <Textarea
          id={id}
          value={text}
          rows={3}
          aria-invalid={rejected || undefined}
          aria-describedby={rejected ? `${id}-rejected` : undefined}
          onChange={event => setText(event.target.value)}
        />
        <div className='flex items-center justify-between gap-2'>
          <span
            id={`${id}-rejected`}
            role='status'
            className='text-xs text-danger'
          >
            {rejected ? t('rejected') : null}
          </span>
          <Button
            type='button'
            size='sm'
            disabled={text.length === 0}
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
            data-slot='stream-clipboard-received'
            className='max-h-40 overflow-auto rounded-control bg-surface-band p-2 text-xs whitespace-pre-wrap [overflow-wrap:anywhere]'
          >
            {received}
          </pre>
        )}
      </div>
    </div>
  )
}
