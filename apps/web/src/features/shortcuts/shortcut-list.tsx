'use client'

import { Suspense, useEffect, useRef, useState } from 'react'
import { IconCirclePlus, IconPencil, IconTrash, IconX } from '@tabler/icons-react'
import dynamic from 'next/dynamic'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { Notice } from '@/components/ui/notice'
import { RowActionButton } from '@/components/ui/row-actions'
import { getDisplayErrorMessage } from '@/lib/error-utils'
import { getBff } from '@/lib/http/bff'
import { deleteShortcutsAction } from '@/server/shortcuts/actions'
import { ActionResultError } from '@/shared/actions/action-result'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import { DeviceShortcutRow } from './device-shortcut-row'
import { ShortcutRow } from './shortcut-row'
import { ShortcutHeaderAction } from './shortcut-sidebar'
import type { ActionResult } from '@/shared/actions/action-result'
import type {
  DeviceShortcut,
  SavedShortcut,
  ShortcutScope,
  WorkflowShortcut
} from '@/shared/contracts/workflow-shortcut'

const emptyDescription: Record<ShortcutScope, string> = {
  managed: 'Pin a virtual device for quick access.',
  external: 'Pin an external device for quick access.',
  all: 'Pin an app or device for quick access.'
}

const deniedCodes = ['unauthenticated', 'forbidden', 'not_found']
const ShortcutEditor = dynamic(() => import('./shortcut-editor').then(module => module.ShortcutEditor))
const DeviceShortcutEditor = dynamic(() =>
  import('./device-shortcut-editor').then(module => module.DeviceShortcutEditor)
)
export function ShortcutList({
  scope,
  ownerId,
  initial,
  canRunWorkflows = true,
  canStart,
  canPinProfile
}: {
  scope: ShortcutScope
  ownerId: string
  initial: ActionResult<SavedShortcut[]>
  canRunWorkflows?: boolean
  canStart: boolean
  canPinProfile: boolean
}) {
  const [items, setItems] = useState(initial.ok ? initial.data : [])
  const { selectedIds, setSelectedIds, clearSelection } = useRowSelection(items)
  const [error, setError] = useState(initial.ok ? '' : getDisplayErrorMessage(new ActionResultError(initial.error)))
  const [denied, setDenied] = useState(!initial.ok && deniedCodes.includes(initial.error.code))
  const [loading, setLoading] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [fullyLoaded, setFullyLoaded] = useState(initial.ok && initial.data.length < (scope === 'all' ? 5 : 3))
  const [editing, setEditing] = useState<
    | (({ kind: 'device'; shortcut?: DeviceShortcut } | { kind: 'workflow'; shortcut?: WorkflowShortcut }) & {
        trigger: HTMLElement
      })
    | null
  >(null)
  const [removal, setRemoval] = useState<SavedShortcut[] | null>(null)
  const [removing, setRemoving] = useState(false)
  const [removeError, setRemoveError] = useState('')
  const [removeStale, setRemoveStale] = useState(false)
  const removeTrigger = useRef<HTMLElement | null>(null)
  const request = useRef<AbortController | null>(null)
  const previous = useRef(initial)
  useEffect(() => () => request.current?.abort(), [])
  const addButton = useRef<HTMLButtonElement>(null)
  const limit = scope === 'all' ? 4 : 2
  useEffect(() => {
    if (previous.current === initial) return
    previous.current = initial
    clearSelection()
    request.current?.abort()
    setLoading(false)
    setDenied(!initial.ok && deniedCodes.includes(initial.error.code))
    if (!initial.ok) {
      // Fresh server data cancels any reload still in flight before it replaces the list, so the two cannot interleave.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setError(getDisplayErrorMessage(new ActionResultError(initial.error)))
      return
    }
    setError('')
    setItems(initial.data)
    setFullyLoaded(initial.data.length <= limit)
    setExpanded(false)
  }, [clearSelection, initial, limit])
  async function reload(expand = false) {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setLoading(true)
    const query = new URLSearchParams({ scope })
    if (!expand) query.set('limit', String(limit + 1))
    try {
      const result = await getBff<SavedShortcut[]>(`/api/bff/shortcuts?${query}`, controller.signal)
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
  const selected = visible.filter(item => selectedIds.has(item.id))
  const selecting = selected.length > 0
  function toggle(id: string) {
    setSelectedIds(current => {
      const next = new Set(current)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }
  function confirmRemoval(targets: SavedShortcut[], trigger: HTMLElement) {
    removeTrigger.current = trigger
    setRemoveError('')
    setRemoveStale(false)
    setRemoval(targets)
  }
  function edit(shortcut: SavedShortcut, trigger: HTMLElement) {
    setEditing(
      shortcut.kind === 'device' ? { kind: 'device', shortcut, trigger } : { kind: 'workflow', shortcut, trigger }
    )
  }
  function save(saved: SavedShortcut) {
    setItems(current =>
      current.some(item => item.id === saved.id)
        ? current.map(item => (item.id === saved.id ? saved : item))
        : [...current, saved]
    )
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
      clearSelection()
      setRemoval(null)
    } catch (cause) {
      setRemoveError(getDisplayErrorMessage(cause, 'Could not remove shortcuts. Try again.'))
    } finally {
      setRemoving(false)
    }
  }
  const addControl = (
    <RowActionButton
      ref={addButton}
      size='icon-header'
      hidden={selecting}
      label='New shortcut'
      className='text-foreground-muted'
      disabled={!!error}
      onClick={canRunWorkflows ? undefined : event => setEditing({ kind: 'device', trigger: event.currentTarget })}
    >
      <IconCirclePlus aria-hidden />
    </RowActionButton>
  )
  return (
    <div className='flex min-w-0 flex-col'>
      <ShortcutHeaderAction>
        {canRunWorkflows ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>{addControl}</DropdownMenuTrigger>
            <DropdownMenuContent align='end'>
              <DropdownMenuItem
                onSelect={() => addButton.current && setEditing({ kind: 'device', trigger: addButton.current })}
              >
                Open an app or device
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => addButton.current && setEditing({ kind: 'workflow', trigger: addButton.current })}
              >
                Run a workflow
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          addControl
        )}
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
                size='icon-header'
                label='Edit shortcut'
                onClick={event => edit(selected[0], event.currentTarget)}
              >
                <IconPencil aria-hidden />
              </RowActionButton>
            )}
            <RowActionButton
              size='icon-header'
              variant='danger-ghost'
              label='Remove selected shortcuts'
              onClick={event => confirmRemoval(selected, event.currentTarget)}
            >
              <IconTrash aria-hidden />
            </RowActionButton>
            <RowActionButton
              size='icon-header'
              label='Clear selection'
              onClick={() => {
                clearSelection()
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
          description={items.length ? 'Showing your last loaded shortcuts.' : undefined}
          details={error}
          actions={
            <Button
              size='sm'
              variant='outline'
              disabled={loading}
              onClick={() => void reload(expanded)}
            >
              {loading ? 'Retrying…' : 'Retry'}
            </Button>
          }
        />
      ) : null}
      {items.length > 0 ? (
        <ul>
          {visible.map(shortcut => {
            const rowActions = {
              selected: selectedIds.has(shortcut.id),
              selecting,
              onToggle: () => toggle(shortcut.id),
              onRemove: (trigger: HTMLElement) => confirmRemoval([shortcut], trigger),
              onEdit: (trigger: HTMLElement) => edit(shortcut, trigger)
            }
            return shortcut.kind === 'device' ? (
              <DeviceShortcutRow
                key={shortcut.id}
                shortcut={shortcut}
                {...rowActions}
              />
            ) : (
              <ShortcutRow
                key={shortcut.id}
                shortcut={shortcut}
                ownerId={ownerId}
                onStale={() => void reload(expanded)}
                {...rowActions}
              />
            )
          })}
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
              if (expanded) clearSelection()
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
        description='This removes the selected shortcuts from My shortcuts.'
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
      <Suspense
        fallback={
          <span
            className='sr-only'
            role='status'
          >
            Opening shortcut editor…
          </span>
        }
      >
        {editing?.kind === 'device' && (
          <DeviceShortcutEditor
            shortcut={editing.shortcut}
            scope={scope}
            onSave={save}
            onClose={() => setEditing(null)}
            onStale={() => void reload(expanded)}
            finalFocus={() => (editing.trigger.isConnected ? editing.trigger : addButton.current)}
          />
        )}
        {editing?.kind === 'workflow' ? (
          <ShortcutEditor
            scope={scope}
            shortcut={editing.shortcut}
            onStale={() => void reload(expanded)}
            canStart={canStart}
            canPinProfile={canPinProfile}
            finalFocus={() => (editing.trigger.isConnected ? editing.trigger : addButton.current)}
            onClose={() => setEditing(null)}
            onSave={save}
            onRemove={id => setItems(current => current.filter(item => item.id !== id))}
          />
        ) : null}
      </Suspense>
    </div>
  )
}
