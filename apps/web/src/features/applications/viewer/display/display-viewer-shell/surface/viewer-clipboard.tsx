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
  prefix = '',
  className,
  portalContainer
}: {
  sessionId: string
  prefix?: '' | '/external-display'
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
          next === 'send' ? text : undefined,
          prefix
        )
        if (controller.signal.aborted) return
        if (next === 'read') {
          setText(value)
          setFeedback(value ? 'Android clipboard loaded.' : 'The Android clipboard is empty.')
        } else {
          setFeedback('Copied to Android. Paste in the Android app.')
        }
      } catch {
        if (controller.signal.aborted) return
        setFeedback(
          next === 'read'
            ? 'Could not read the Android clipboard. Check the viewer connection and try again.'
            : 'Could not confirm the copy to Android. Check the Android clipboard before retrying.'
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
            pendingLabel='Reading…'
            onClick={() => run('read')}
          >
            Read Android clipboard
          </MutationButton>
          <CopyButton
            size='md'
            variant='secondary'
            value={text}
            label='Copy to this device'
            disabled={pending || !text}
          />
          <MutationButton
            disabled={pending}
            pending={pending && operation === 'send'}
            pendingLabel='Sending…'
            onClick={() => run('send')}
          >
            Copy to Android clipboard
          </MutationButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
