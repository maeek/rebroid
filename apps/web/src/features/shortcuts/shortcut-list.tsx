'use client'

import { useEffect, useRef, useState } from 'react'
import { IconCirclePlus, IconPencil, IconTrash, IconX } from '@tabler/icons-react'
import dynamic from 'next/dynamic'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { Notice } from '@/components/ui/notice'
import { RowActionButton } from '@/components/ui/row-actions'
import { getDisplayErrorMessage } from '@/lib/error-utils'
import { getBff } from '@/lib/http/bff'
import { deleteShortcutsAction } from '@/server/shortcuts/actions'
import { ActionResultError } from '@/shared/actions/action-result'
import { ShortcutRow } from './shortcut-row'
import { ShortcutHeaderAction } from './shortcut-sidebar'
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
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [removal, setRemoval] = useState<WorkflowShortcut[] | null>(null)
  const [removing, setRemoving] = useState(false)
  const [removeError, setRemoveError] = useState('')
  const [removeStale, setRemoveStale] = useState(false)
  const removeTrigger = useRef<HTMLButtonElement | null>(null)
  const request = useRef<AbortController | null>(null)
  const previous = useRef(initial)
  useEffect(() => () => request.current?.abort(), [])
  const addButton = useRef<HTMLButtonElement>(null)
  const limit = scope === 'all' ? 4 : 2
  useEffect(() => {
    if (previous.current === initial) return
    previous.current = initial
    setSelectedIds([])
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
  const hint = !items.length && !error ? emptyDescription[scope] : undefined
  const visible = expanded ? items : items.slice(0, limit)
  const selected = visible.filter(item => selectedIds.includes(item.id))
  const selecting = selected.length > 0
  function toggle(id: string) {
    setSelectedIds(current => (current.includes(id) ? current.filter(value => value !== id) : [...current, id]))
  }
  function confirmRemoval(targets: WorkflowShortcut[], trigger: HTMLButtonElement) {
    removeTrigger.current = trigger
    setRemoveError('')
    setRemoveStale(false)
    setRemoval(targets)
  }
  async function remove() {
    if (!removal || removing) return
    setRemoving(true)
    try {
      const result = await deleteShortcutsAction(removal.map(({ id, revision }) => ({ id, revision })))
      if (!result.ok) {
        setRemoveError(getDisplayErrorMessage(new ActionResultError(result.error)))
        if (result.error.code === 'conflict') {
          setRemoveStale(true)
          void reload(expanded)
        }
        return
      }
      const removed = new Set(removal.map(item => item.id))
      setItems(current => current.filter(item => !removed.has(item.id)))
      setSelectedIds([])
      setRemoval(null)
    } catch (cause) {
      setRemoveError(getDisplayErrorMessage(cause, 'Could not remove shortcuts. Try again.'))
    } finally {
      setRemoving(false)
    }
  }
  return (
    <div className='flex min-w-0 flex-col'>
      <ShortcutHeaderAction>
        <RowActionButton
          ref={addButton}
          size='icon-md'
          hidden={selecting}
          label='New shortcut'
          className='text-foreground-muted'
          disabled={!!error}
          onClick={event => setEditing({ trigger: event.currentTarget })}
        >
          <IconCirclePlus aria-hidden />
        </RowActionButton>
        {selecting && (
          <div
            data-shortcut-selection
            role='group'
            aria-label='Shortcut selection'
            className='flex items-center gap-0.5'
          >
            <span
              role='status'
              className='me-auto text-sm font-medium'
            >
              {selected.length} selected
            </span>
            {selected.length === 1 && (
              <RowActionButton
                size='icon-md'
                label='Edit shortcut'
                onClick={event => setEditing({ shortcut: selected[0], trigger: event.currentTarget })}
              >
                <IconPencil aria-hidden />
              </RowActionButton>
            )}
            <RowActionButton
              size='icon-md'
              variant='danger-ghost'
              label='Remove selected shortcuts'
              onClick={event => confirmRemoval(selected, event.currentTarget)}
            >
              <IconTrash aria-hidden />
            </RowActionButton>
            <RowActionButton
              size='icon-md'
              label='Clear selection'
              onClick={() => {
                setSelectedIds([])
                requestAnimationFrame(() => addButton.current?.focus())
              }}
            >
              <IconX aria-hidden />
            </RowActionButton>
          </div>
        )}
      </ShortcutHeaderAction>
      {hint ? <p className='mt-1 text-sm text-foreground-muted'>{hint}</p> : null}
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
        <ul>
          {visible.map(shortcut => (
            <ShortcutRow
              key={shortcut.id}
              shortcut={shortcut}
              ownerId={ownerId}
              selected={selectedIds.includes(shortcut.id)}
              selecting={selecting}
              onToggle={() => toggle(shortcut.id)}
              onRemove={trigger => confirmRemoval([shortcut], trigger)}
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
            if (fullyLoaded) {
              if (expanded) setSelectedIds([])
              setExpanded(!expanded)
            } else void reload(true)
          }}
        >
          {expanded ? 'Show fewer' : 'Show more'}
        </Button>
      ) : null}
      <ConfirmMutationDialog
        open={!!removal}
        title={removal?.length === 1 ? `Remove “${removal[0].name}”?` : `Remove ${removal?.length} shortcuts?`}
        description='This removes the selected shortcuts from My shortcuts. Their workflows and run history stay available.'
        confirmLabel={removal?.length === 1 ? 'Remove shortcut' : 'Remove shortcuts'}
        pendingLabel='Removing…'
        pending={removing}
        error={removeError}
        confirmDisabled={removeStale}
        finalFocus={() => (removeTrigger.current?.isConnected ? removeTrigger.current : addButton.current)}
        onConfirm={() => void remove()}
        onOpenChange={open => {
          if (!open) setRemoval(null)
        }}
      />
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
    </div>
  )
}
