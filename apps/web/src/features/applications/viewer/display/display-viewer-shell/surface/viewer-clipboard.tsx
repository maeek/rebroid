'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { IconClipboard } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { FormField } from '@/components/ui/form-field'
import { MutationButton } from '@/components/ui/mutation-button'
import { Textarea } from '@/components/ui/textarea'
import { transferClipboard } from '../../live-clipboard'

export const ViewerClipboard = ({
  sessionId,
  prefix = '',
  className,
  portalContainer
}: {
  sessionId: string
  prefix?: '' | '/external-display'
  className?: string
  portalContainer?: HTMLElement
}) => {
  const t = useTranslations('viewer.clipboard')
  const [text, setText] = useState('')
  const [feedback, setFeedback] = useState('')
  const [operation, setOperation] = useState<'read' | 'send'>('read')
  const [pending, startTransition] = useTransition()
  const current = useRef<AbortController | null>(null)
  useEffect(() => () => current.current?.abort(), [sessionId])

  const run = (next: typeof operation) => {
    const controller = new AbortController()
    current.current = controller
    setOperation(next)
    setFeedback('')
    startTransition(async () => {
      try {
        const value = await transferClipboard(
          sessionId,
          AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
          next === 'send' ? text : undefined,
          prefix
        )
        if (controller.signal.aborted) return
        if (next === 'read') {
          setText(value)
          setFeedback(value ? t('loaded') : t('empty'))
        } else {
          setFeedback(t('sent'))
        }
      } catch {
        if (controller.signal.aborted) return
        setFeedback(next === 'read' ? t('readFailed') : t('sendFailed'))
      }
    })
  }
  return (
    <Dialog
      onOpenChange={open => {
        if (!open) current.current?.abort()
        setFeedback('')
      }}
    >
      <DialogTrigger asChild>
        <Button
          type='button'
          size='icon-md'
          variant='ghost'
          className={className ?? 'size-8'}
          aria-label={t('title')}
          title={t('title')}
        >
          <IconClipboard className='size-3.5' />
        </Button>
      </DialogTrigger>
      <DialogContent portalContainer={portalContainer}>
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
        </DialogHeader>
        <FormField
          label={t('text')}
          layout='vertical'
        >
          <Textarea
            value={text}
            rows={5}
            maxLength={64 * 1024}
            placeholder={t('placeholder')}
            disabled={pending}
            onChange={event => {
              setText(event.target.value)
              setFeedback('')
            }}
          />
        </FormField>
        {feedback && (
          <p
            role='status'
            className='text-sm text-foreground-muted'
          >
            {feedback}
          </p>
        )}
        <DialogFooter className='grid grid-cols-1 sm:flex sm:flex-wrap'>
          <MutationButton
            variant='secondary'
            disabled={pending}
            pending={pending && operation === 'read'}
            pendingLabel={t('reading')}
            onClick={() => run('read')}
          >
            {t('read')}
          </MutationButton>
          <CopyButton
            size='md'
            variant='secondary'
            value={text}
            label={t('copyHere')}
            disabled={pending || !text}
          />
          <MutationButton
            disabled={pending}
            pending={pending && operation === 'send'}
            pendingLabel={t('sending')}
            onClick={() => run('send')}
          >
            {t('send')}
          </MutationButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
