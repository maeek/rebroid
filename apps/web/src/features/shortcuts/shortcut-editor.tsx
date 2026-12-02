'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { Switch } from '@/components/ui/switch'
import { getDisplayErrorMessage } from '@/lib/error-utils'
import { getBff } from '@/lib/http/bff'
import { deleteShortcutAction, saveShortcutAction } from '@/server/shortcuts/actions'
import { ActionResultError } from '@/shared/actions/action-result'
import type {
  ShortcutScope,
  WorkflowShortcut,
  WorkflowShortcutInput,
  ShortcutOptions
} from '@/shared/contracts/workflow-shortcut'

type Props = {
  scope: ShortcutScope
  shortcut?: WorkflowShortcut
  prefill?: WorkflowShortcutInput
  onStale?: () => void
  canStart: boolean
  canPinProfile: boolean
  finalFocus: () => HTMLElement | null
  onClose: () => void
  onSave: (shortcut: WorkflowShortcut) => void
  onRemove?: (id: string) => void
}

export function ShortcutEditor({
  scope,
  shortcut,
  prefill,
  onStale,
  canStart,
  canPinProfile,
  finalFocus,
  onClose,
  onSave,
  onRemove
}: Props) {
  const seed = shortcut ?? prefill
  const managed = seed?.target.kind === 'managed' ? seed.target : undefined
  const pinned = managed?.profile.binding === 'pinned' ? managed.profile : undefined
  const [name, setName] = useState(seed?.name ?? '')
  const [workflow, setWorkflow] = useState(seed?.automationId ?? '')
  const [targetValue, setTargetValue] = useState(seed ? seed.target.kind + ':' + seed.target.targetDeviceId : '')
  const [start, setStart] = useState(managed?.startPolicy === 'start-if-needed')
  const [openViewer, setOpenViewer] = useState(seed?.presentation === 'open-viewer-on-success')
  const [binding, setBinding] = useState<'current' | 'persistent' | 'temporary'>(pinned?.profileMode ?? 'current')
  const [profileName, setProfileName] = useState(pinned?.profileName ?? 'default')
  const [options, setOptions] = useState<ShortcutOptions>()
  const [optionsError, setOptionsError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(true)
  const [confirm, setConfirm] = useState<'discard' | 'remove' | null>(null)
  const dirty = useRef(false)
  const pending = useRef(false)
  useEffect(() => {
    const controller = new AbortController()
    setOptionsError('')
    void getBff<ShortcutOptions>(`/api/bff/shortcuts/options?${new URLSearchParams({ scope })}`, controller.signal)
      .then(result => {
        if (!controller.signal.aborted) setOptions(result)
      })
      .catch(cause => {
        if (!controller.signal.aborted)
          setOptionsError(getDisplayErrorMessage(cause, 'Could not load workflow and target choices.'))
      })
    return () => controller.abort()
  }, [scope, attempt])
  const targets = options?.targets ?? []
  const target = targets.find(option => option.kind + ':' + option.id === targetValue)
  const selectedWorkflow = options?.workflows.find(option => option.id === workflow)
  const targetLabel = scope === 'all' ? 'App or device' : scope === 'managed' ? 'App' : 'Device'
  const change = <T,>(setValue: (value: T) => void, value: T) => {
    dirty.current = true
    setValue(value)
  }
  const requestClose = () => {
    if (pending.current) return
    if (dirty.current) setConfirm('discard')
    else setOpen(false)
  }
  async function save(event: FormEvent) {
    event.preventDefault()
    // The launcher can open this portal from inside its own Run workflow form.
    event.stopPropagation()
    if (pending.current || !target || !selectedWorkflow || !name.trim()) return
    const input: WorkflowShortcutInput = {
      name: name.trim(),
      automationId: workflow,
      presentation: openViewer ? 'open-viewer-on-success' : 'stay-here',
      target:
        target.kind === 'external'
          ? { kind: 'external', targetDeviceId: target.id }
          : {
              kind: 'managed',
              targetDeviceId: target.id,
              startPolicy: start ? 'start-if-needed' : 'require-running',
              profile:
                binding === 'current'
                  ? { binding: 'current' }
                  : {
                      binding: 'pinned',
                      profileMode: binding,
                      profileName: binding === 'temporary' ? 'temporary' : profileName.trim()
                    }
            }
    }
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const result = await saveShortcutAction(
        input,
        shortcut ? { id: shortcut.id, revision: shortcut.revision } : undefined
      )
      if (!result.ok) {
        if (result.error.code === 'conflict') onStale?.()
        setError(getDisplayErrorMessage(new ActionResultError(result.error)))
        return
      }
      onSave(result.data)
      setOpen(false)
    } catch {
      setError('Could not save your shortcut. Your changes are still here.')
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  async function remove() {
    if (!shortcut || pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const result = await deleteShortcutAction(shortcut.id, shortcut.revision)
      if (!result.ok) {
        if (result.error.code === 'conflict') onStale?.()
        setError(getDisplayErrorMessage(new ActionResultError(result.error)))
        return
      }
      onRemove?.(shortcut.id)
      setConfirm(null)
      setOpen(false)
    } catch {
      setError('Could not remove your shortcut. Try again.')
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  return (
    <>
      <Dialog
        open={open}
        onOpenChange={next => {
          if (!next) requestClose()
        }}
        onOpenChangeComplete={next => {
          if (!next) onClose()
        }}
      >
        <DialogContent finalFocus={finalFocus}>
          <DialogHeader>
            <DialogTitle>{shortcut ? 'Edit shortcut' : 'New shortcut'}</DialogTitle>
            <DialogDescription>Run a saved workflow on one app or device.</DialogDescription>
          </DialogHeader>
          <form
            className='grid gap-5'
            onSubmit={event => void save(event)}
          >
            {optionsError ? (
              <Notice
                tone='warning'
                title='Choices unavailable'
                description={optionsError}
              >
                <Button
                  type='button'
                  size='sm'
                  variant='outline'
                  onClick={() => setAttempt(n => n + 1)}
                >
                  Retry
                </Button>
              </Notice>
            ) : null}
            {!options && !optionsError ? (
              <span
                role='status'
                className='text-sm text-foreground-muted'
              >
                Loading workflows and targets…
              </span>
            ) : null}
            <FormField
              layout='vertical'
              label='Workflow'
              error={
                options && workflow && !selectedWorkflow
                  ? 'This workflow is unavailable. Choose another workflow.'
                  : undefined
              }
              required
              hint={
                options && !options.workflows.length ? 'You need a runnable workflow to save a shortcut.' : undefined
              }
            >
              <SingleSelectCombobox
                disabled={busy || !options?.workflows.length}
                value={selectedWorkflow ? workflow : ''}
                options={options?.workflows.map(item => ({ value: item.id, label: item.name })) ?? []}
                placeholder='Choose a workflow'
                onValueChange={id => {
                  change(setWorkflow, id)
                  if (!name || name === selectedWorkflow?.name)
                    setName(options?.workflows.find(item => item.id === id)?.name.slice(0, 60) ?? '')
                }}
              />
            </FormField>
            <FormField
              layout='vertical'
              label={targetLabel}
              error={
                options && targetValue && !target ? 'This target is unavailable. Choose another target.' : undefined
              }
              required
              hint={options && !targets.length ? 'No eligible targets are available.' : undefined}
            >
              <SingleSelectCombobox
                disabled={busy || !targets.length}
                value={target ? targetValue : ''}
                options={targets.map(item => ({
                  value: item.kind + ':' + item.id,
                  label: item.name,
                  group: item.kind === 'managed' ? 'Apps' : 'Devices'
                }))}
                placeholder={
                  'Choose ' + (scope === 'external' ? 'a device' : 'an app' + (scope === 'all' ? ' or device' : ''))
                }
                onValueChange={value => change(setTargetValue, value)}
              />
            </FormField>
            <FormField
              layout='vertical'
              label='Shortcut name'
              required
            >
              <Input
                value={name}
                onChange={event => change(setName, event.target.value)}
                required
                maxLength={60}
                disabled={busy}
                placeholder='Show shop card'
              />
            </FormField>
            {target?.kind === 'external' ? (
              <p className='text-sm text-foreground-muted'>
                The device needs a verified connection when you run this shortcut.
              </p>
            ) : null}
            {target?.kind === 'managed' && (canPinProfile || binding !== 'current') ? (
              <>
                <FormField
                  layout='vertical'
                  label='App profile'
                  controlId='shortcut-profile'
                >
                  <Select
                    value={binding}
                    onValueChange={value => change(setBinding, value)}
                    disabled={busy}
                  >
                    <SelectTrigger
                      id='shortcut-profile'
                      className='w-full'
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value='current'>Current app profile</SelectItem>
                      <SelectItem
                        value='persistent'
                        disabled={!canPinProfile}
                      >
                        Named profile
                      </SelectItem>
                      <SelectItem
                        value='temporary'
                        disabled={!canPinProfile}
                      >
                        Temporary profile
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </FormField>
                {binding === 'persistent' ? (
                  <FormField
                    layout='vertical'
                    label='Profile name'
                    required
                  >
                    <Input
                      value={profileName}
                      onChange={event => change(setProfileName, event.target.value)}
                      required
                      maxLength={64}
                      disabled={busy}
                    />
                  </FormField>
                ) : null}
              </>
            ) : null}
            {target?.kind === 'managed' && (canStart || start) ? (
              <FormField
                layout='horizontal'
                label='Start app if stopped'
              >
                <Switch
                  checked={start}
                  onCheckedChange={value => change(setStart, value)}
                  disabled={busy || (!canStart && !start)}
                />
              </FormField>
            ) : null}
            <FormField
              layout='horizontal'
              label='Open viewer after success'
              description='Leave off to run silently and stay on this page.'
            >
              <Switch
                checked={openViewer}
                disabled={busy}
                onCheckedChange={value => change(setOpenViewer, value)}
              />
            </FormField>
            {error && confirm !== 'remove' ? <Notice tone='danger'>{error}</Notice> : null}
            <DialogFooter>
              {shortcut ? (
                <Button
                  type='button'
                  variant='danger-ghost'
                  className='me-auto'
                  disabled={busy}
                  onClick={() => {
                    setError('')
                    setConfirm('remove')
                  }}
                >
                  Remove
                </Button>
              ) : null}
              <Button
                type='button'
                variant='outline'
                disabled={busy}
                onClick={requestClose}
              >
                Cancel
              </Button>
              <MutationButton
                type='submit'
                pending={busy && !confirm}
                pendingLabel='Saving…'
                disabled={
                  !name.trim() ||
                  !selectedWorkflow ||
                  !target ||
                  (target.kind === 'managed' && binding === 'persistent' && !profileName.trim())
                }
              >
                Save shortcut
              </MutationButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <ConfirmMutationDialog
        open={confirm === 'remove'}
        title={`Remove “${shortcut?.name}”?`}
        description='The workflow, target and existing runs stay available.'
        confirmLabel='Remove shortcut'
        pendingLabel='Removing…'
        pending={busy}
        error={error}
        onConfirm={() => void remove()}
        onOpenChange={next => {
          if (!next) {
            setConfirm(null)
            setError('')
          }
        }}
      />
      <ConfirmMutationDialog
        open={confirm === 'discard'}
        title='Discard shortcut changes?'
        description='Your edits to this shortcut will be discarded.'
        confirmLabel='Discard'
        cancelLabel='Keep editing'
        tone='warning'
        onConfirm={() => {
          setConfirm(null)
          setOpen(false)
        }}
        onOpenChange={next => {
          if (!next) setConfirm(null)
        }}
      />
    </>
  )
}
