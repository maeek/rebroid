'use client'

import { useState } from 'react'
import { CopyButton } from '@/components/ui/copy-button'
import { FormField } from '@/components/ui/form-field'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { Textarea } from '@/components/ui/textarea'
import { requestClipboard } from '@/features/applications/viewer/display/live-clipboard'

const androidControls = [
  { command: 'back', label: 'Back' },
  { command: 'home', label: 'Home' },
  { command: 'recents', label: 'Recent apps' }
]

export function ExternalViewerControls({
  sessionId,
  canControl,
  canClipboard,
  clipboard,
  onClipboardChange,
  onReadClipboard
}: {
  sessionId: string
  canControl: boolean
  canClipboard: boolean
  clipboard: string
  onClipboardChange: (text: string) => void
  onReadClipboard: () => void
}) {
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')
  const request = async (operation: string) => {
    if (pending) return
    setPending(operation)
    setError('')
    setFeedback('')
    try {
      const signal = AbortSignal.timeout(6_000)
      if (operation === 'read') {
        onReadClipboard()
        await requestClipboard(sessionId, { action: 'read' }, signal, '/external-display')
        return
      }
      if (operation === 'write') {
        await requestClipboard(sessionId, { action: 'write', text: clipboard }, signal, '/external-display')
        setFeedback('Copied to Android. Paste in the Android app.')
        return
      }
      const route = `/external-display/rebroid/display/public/sessions/${encodeURIComponent(sessionId)}`
      const response = await fetch(`${route}/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: operation }),
        signal
      })
      if (!response.ok) throw new Error('Viewer operation failed.')
    } catch {
      if (operation === 'read')
        setError('Could not read the Android clipboard. Check the viewer connection and try again.')
      else if (operation === 'write')
        setError('Could not confirm the copy to Android. Check the Android clipboard before retrying.')
      else setError('The live viewer could not complete the action. Check the connection and try again.')
    } finally {
      setPending('')
    }
  }

  return (
    <>
      {error ? <Notice tone='danger'>{error}</Notice> : null}
      {canControl ? (
        <div
          className='flex flex-wrap gap-2'
          role='group'
          aria-label='Android navigation'
        >
          {androidControls.map(({ command, label }) => (
            <MutationButton
              key={command}
              variant='outline'
              pending={pending === command}
              pendingLabel='Sending…'
              disabled={Boolean(pending)}
              onClick={() => void request(command)}
            >
              {label}
            </MutationButton>
          ))}
        </div>
      ) : null}
      {canClipboard ? (
        <Section
          title='Clipboard'
          surface='panel'
        >
          <FormField
            label='Clipboard text'
            layout='vertical'
          >
            <Textarea
              name='clipboard'
              value={clipboard}
              maxLength={64 * 1024}
              disabled={Boolean(pending)}
              onChange={event => {
                onClipboardChange(event.target.value)
                setFeedback('')
                setError('')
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
          <div className='flex flex-wrap gap-2'>
            <MutationButton
              variant='outline'
              pending={pending === 'read'}
              pendingLabel='Reading…'
              disabled={Boolean(pending)}
              onClick={() => void request('read')}
            >
              Read Android clipboard
            </MutationButton>
            <MutationButton
              variant='outline'
              pending={pending === 'write'}
              pendingLabel='Sending…'
              disabled={Boolean(pending) || !clipboard}
              onClick={() => void request('write')}
            >
              Copy to Android clipboard
            </MutationButton>
            <CopyButton
              label='Copy to this device'
              value={clipboard}
              disabled={!clipboard}
            />
          </div>
        </Section>
      ) : null}
    </>
  )
}
