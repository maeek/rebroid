'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { IconClipboard } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { FormField } from '@/components/ui/form-field'
import { MutationButton } from '@/components/ui/mutation-button'
import { Textarea } from '@/components/ui/textarea'
import { transferClipboard } from '../../live-clipboard'

export const ViewerClipboard = ({
  sessionId,
  className,
  portalContainer
}: {
  sessionId: string
  className?: string
  portalContainer?: HTMLElement
}) => {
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
          next === 'send' ? text : undefined
        )
        if (controller.signal.aborted) return
        if (next === 'read') {
          setText(value)
          setFeedback(value ? 'Read from device clipboard.' : 'The device clipboard is empty.')
        } else {
          setFeedback('Saved to device clipboard.')
        }
      } catch (error) {
        if (controller.signal.aborted) return
        setFeedback(
          error instanceof Error && error.name === 'Error'
            ? error.message
            : 'No clipboard text received. Copy text on Android and try again.'
        )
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
          aria-label='Device clipboard'
          title='Device clipboard'
        >
          <IconClipboard className='size-3.5' />
        </Button>
      </DialogTrigger>
      <DialogContent portalContainer={portalContainer}>
        <DialogHeader>
          <DialogTitle>Device clipboard</DialogTitle>
        </DialogHeader>
        <FormField
          label='Clipboard text'
          layout='vertical'
        >
          <Textarea
            value={text}
            rows={5}
            maxLength={64 * 1024}
            placeholder='Paste or type text here'
            disabled={pending}
            onChange={event => setText(event.target.value)}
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
        <DialogFooter className='grid grid-cols-2 sm:flex'>
          <MutationButton
            variant='secondary'
            disabled={pending}
            pending={pending && operation === 'read'}
            pendingLabel='Reading…'
            onClick={() => run('read')}
          >
            Read from device
          </MutationButton>
          <CopyButton
            size='md'
            variant='secondary'
            value={text}
            label='Copy text'
            disabled={pending || !text}
          />
          <MutationButton
            className='col-span-2'
            disabled={pending}
            pending={pending && operation === 'send'}
            pendingLabel='Sending…'
            onClick={() => run('send')}
          >
            Send to device
          </MutationButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
