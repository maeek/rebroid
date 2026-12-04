'use client'

import { useEffect, useRef, useState } from 'react'
import { IconPlus } from '@tabler/icons-react'
import dynamic from 'next/dynamic'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { getDisplayErrorMessage } from '@/lib/error-utils'
import { getBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import { ShortcutRow } from './shortcut-row'
import type { ActionResult } from '@/shared/actions/action-result'
import type { ShortcutScope, WorkflowShortcut } from '@/shared/contracts/workflow-shortcut'

const emptyDescription: Record<ShortcutScope, string> = {
  managed: 'Save a workflow with its target app to run it here.',
  external: 'Save a workflow with its target device to run it here.',
  all: 'Save a workflow with its target app or device to run it here.'
}

const deniedCodes = ['unauthenticated', 'forbidden', 'not_found']
const ShortcutEditor = dynamic(() => import('./shortcut-editor').then(module => module.ShortcutEditor))
export function ShortcutList({
  scope,
  ownerId,
  initial,
  canStart,
  canPinProfile
}: {
  scope: ShortcutScope
  ownerId: string
  initial: ActionResult<WorkflowShortcut[]>
  canStart: boolean
  canPinProfile: boolean
}) {
  const [items, setItems] = useState(initial.ok ? initial.data : [])
  const [error, setError] = useState(initial.ok ? '' : getDisplayErrorMessage(new ActionResultError(initial.error)))
  const [denied, setDenied] = useState(!initial.ok && deniedCodes.includes(initial.error.code))
  const [loading, setLoading] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [fullyLoaded, setFullyLoaded] = useState(initial.ok && initial.data.length < (scope === 'all' ? 5 : 3))
  const [editing, setEditing] = useState<{ shortcut?: WorkflowShortcut; trigger: HTMLButtonElement } | null>(null)
  const request = useRef<AbortController | null>(null)
  const previous = useRef(initial)
  useEffect(() => () => request.current?.abort(), [])
  const addButton = useRef<HTMLButtonElement>(null)
  const limit = scope === 'all' ? 4 : 2
  useEffect(() => {
    if (previous.current === initial) return
    previous.current = initial
    request.current?.abort()
    setLoading(false)
    setDenied(!initial.ok && deniedCodes.includes(initial.error.code))
    if (!initial.ok) {
      setError(getDisplayErrorMessage(new ActionResultError(initial.error)))
      return
    }
    setError('')
    setItems(initial.data)
    setFullyLoaded(initial.data.length <= limit)
    setExpanded(false)
  }, [initial, limit])
  async function reload(expand = false) {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setLoading(true)
    const query = new URLSearchParams({ scope })
    if (!expand) query.set('limit', String(limit + 1))
    try {
      const result = await getBff<WorkflowShortcut[]>(`/api/bff/shortcuts?${query}`, controller.signal)
      if (controller.signal.aborted) return
      setItems(result)
      setFullyLoaded(expand || result.length <= limit)
      setExpanded(expand)
      setError('')
    } catch (cause) {
      if (controller.signal.aborted) return
      setDenied(cause instanceof ActionResultError && deniedCodes.includes(cause.failure.code))
      setError(getDisplayErrorMessage(cause, 'Could not load shortcuts. Try again.'))
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }
  if (denied) return null
  return (
    <Section
      surface={scope === 'all' ? 'plain' : 'panel'}
      title='My shortcuts'
      className={scope === 'all' ? undefined : 'max-w-lg self-start p-5'}
      headingSpacing={items.length || error ? 'compact' : 'none'}
      titleClassName='items-center gap-3'
      actions={
        <Button
          ref={addButton}
          variant='outline'
          className='h-(--page-header-control-size)'
          disabled={!!error}
          onClick={event => setEditing({ trigger: event.currentTarget })}
        >
          <IconPlus aria-hidden />
          New shortcut
        </Button>
      }
    >
      {!items.length && !error ? <p className='mt-1 text-sm text-foreground-muted'>{emptyDescription[scope]}</p> : null}
      {error ? (
        <Notice
          tone='warning'
          title='Could not load shortcuts'
          description={error}
        >
          <Button
            size='sm'
            variant='outline'
            disabled={loading}
            onClick={() => void reload()}
          >
            Retry
          </Button>
        </Notice>
      ) : null}
      {items.length > 0 ? (
        <ul
          className={
            scope === 'all' ? 'grid max-w-[48.75rem] gap-x-4 md:grid-cols-2' : 'divide-y divide-surface-border/60'
          }
        >
          {(expanded ? items : items.slice(0, limit)).map(shortcut => (
            <ShortcutRow
              key={shortcut.id}
              shortcut={shortcut}
              ownerId={ownerId}
              onStale={() => void reload(expanded)}
              onEdit={trigger => setEditing({ shortcut, trigger })}
            />
          ))}
        </ul>
      ) : null}
      {!error && (!fullyLoaded || items.length > limit) ? (
        <Button
          variant='link'
          size='sm'
          className='min-h-11 self-start'
          aria-expanded={expanded}
          disabled={loading}
          onClick={() => {
            if (fullyLoaded) setExpanded(!expanded)
            else void reload(true)
          }}
        >
          {expanded ? 'Show fewer' : 'Show more'}
        </Button>
      ) : null}
      {editing ? (
        <ShortcutEditor
          scope={scope}
          shortcut={editing.shortcut}
          onStale={() => void reload(expanded)}
          canStart={canStart}
          canPinProfile={canPinProfile}
          finalFocus={() => (editing.trigger.isConnected ? editing.trigger : addButton.current)}
          onClose={() => setEditing(null)}
          onSave={saved =>
            setItems(current =>
              current.some(item => item.id === saved.id)
                ? current.map(item => (item.id === saved.id ? saved : item))
                : [...current, saved]
            )
          }
          onRemove={id => setItems(current => current.filter(item => item.id !== id))}
        />
      ) : null}
    </Section>
  )
}
