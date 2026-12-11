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
import { useValueChange } from '@/hooks/use-value-change'
import { getDisplayErrorMessage } from '@/lib/error-utils'
import { getBff } from '@/lib/http/bff'
import { deleteShortcutAction, saveShortcutAction } from '@/server/shortcuts/actions'
import { ActionResultError } from '@/shared/actions/action-result'
import { inventoryLabels } from '@/shared/model/applications/inventory-labels'
import { missingShortcutInputs } from '@/shared/model/shortcut-inputs'
import { ExternalDeviceArtwork } from '@/shared/ui/app-icon/external-device-artwork'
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

const targetLabels: Record<ShortcutScope, string> = { all: 'App or device', managed: 'App', external: 'Device' }

function secretHint(configured: boolean, required: boolean) {
  if (configured) return 'Uses the workflow’s saved secret unless you enter a value at launch.'
  if (required) return 'Enter this secret at launch.'
  return 'Optional secret. Enable input review to supply it at launch.'
}

function defaultHint(value?: string) {
  if (value === undefined) return 'No workflow default.'
  return value ? 'The workflow default is “' + value + '”.' : 'The workflow default is empty.'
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
  const [settings, setSettings] = useState(seed?.inputSettings)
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
  useValueChange([scope, attempt], () => setOptionsError(''))
  useEffect(() => {
    const controller = new AbortController()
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
  const revision = selectedWorkflow?.inputRevision ?? 0
  const currentSettings = settings?.revision === revision ? settings : undefined
  const textValues = currentSettings?.textValues ?? {}
  const missing = selectedWorkflow ? missingShortcutInputs(selectedWorkflow, textValues) : []
  const targetLabel = targetLabels[scope]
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
      ...(selectedWorkflow.inputs?.length && {
        inputSettings: { revision, textValues, askBeforeRun: currentSettings?.askBeforeRun ?? false }
      }),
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
                  if (id !== workflow) setSettings(undefined)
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
                  Artwork: item.kind === 'external' ? ExternalDeviceArtwork : undefined,
                  label: item.name,
                  group: item.kind === 'managed' ? inventoryLabels.managed : inventoryLabels.external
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
            {selectedWorkflow?.inputs?.length ? (
              <fieldset
                className='grid gap-3'
                disabled={busy}
              >
                <legend className='mb-2 text-sm font-medium'>Shortcut inputs</legend>
                <p className='text-sm text-foreground-muted'>
                  Saved text is reused on every run. Leave a field empty to use its workflow default. Secrets can be
                  entered for one run or taken from the workflow.
                </p>
                {settings && !currentSettings ? (
                  <Notice tone='warning'>Workflow inputs changed. Review these fields before saving.</Notice>
                ) : null}
                {selectedWorkflow.inputs.map(input =>
                  input.type === 'text' ? (
                    <FormField
                      key={input.key}
                      label={input.key}
                      layout='vertical'
                      hint={defaultHint(input.default)}
                    >
                      <Input
                        value={textValues[input.key] ?? ''}
                        maxLength={4096}
                        placeholder={input.default === undefined ? 'Enter reusable text' : 'Use workflow default'}
                        onChange={event => {
                          const next = { ...textValues }
                          if (event.target.value) next[input.key] = event.target.value
                          else delete next[input.key]
                          change(setSettings, {
                            revision,
                            textValues: next,
                            askBeforeRun: currentSettings?.askBeforeRun ?? false
                          })
                        }}
                      />
                    </FormField>
                  ) : (
                    <p
                      key={input.key}
                      className='text-sm'
                    >
                      {input.key} ·{' '}
                      {secretHint(!!selectedWorkflow.configuredSecrets?.includes(input.key), !!input.required)}
                    </p>
                  )
                )}
                <FormField
                  layout='horizontal'
                  label='Review inputs before each run'
                  description={
                    missing.length
                      ? 'At launch, enter ' + missing.map(input => input.key).join(', ') + '.'
                      : 'Review or change values for a single run.'
                  }
                >
                  <Switch
                    checked={!!missing.length || !!currentSettings?.askBeforeRun}
                    disabled={busy || !!missing.length}
                    onCheckedChange={askBeforeRun => change(setSettings, { revision, textValues, askBeforeRun })}
                  />
                </FormField>
              </fieldset>
            ) : null}
            {target?.kind === 'external' ? (
              <p className='text-sm text-foreground-muted'>
                The device needs a verified connection when you run this shortcut, unless you let workflows connect it.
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
