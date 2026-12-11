'use client'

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
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { Switch } from '@/components/ui/switch'
import { inventoryLabels } from '@/shared/model/applications/inventory-labels'
import { ExternalDeviceArtwork } from '@/shared/ui/app-icon/external-device-artwork'
import { targetOptionValue } from './shortcut-draft'
import { ShortcutInputsFieldset, ShortcutManagedTargetFields } from './shortcut-editor-fields'
import { useShortcutEditor } from './use-shortcut-editor'
import type { ShortcutScope, WorkflowShortcut, WorkflowShortcutInput } from '@/shared/contracts/workflow-shortcut'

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

export function ShortcutEditor({ canStart, canPinProfile, finalFocus, onClose, ...options }: Props) {
  const editor = useShortcutEditor(options)
  const { scope, shortcut } = options
  const {
    draft,
    dispatch,
    options: choices,
    optionsError,
    targets,
    target,
    selectedWorkflow,
    error,
    busy,
    confirm
  } = editor
  return (
    <>
      <Dialog
        open={editor.open}
        onOpenChange={next => {
          if (!next) editor.requestClose()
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
            onSubmit={event => void editor.save(event)}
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
                  onClick={editor.retryOptions}
                >
                  Retry
                </Button>
              </Notice>
            ) : null}
            {!choices && !optionsError ? (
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
                choices && draft.workflow && !selectedWorkflow
                  ? 'This workflow is unavailable. Choose another workflow.'
                  : undefined
              }
              required
              hint={
                choices && !choices.workflows.length ? 'You need a runnable workflow to save a shortcut.' : undefined
              }
            >
              <SingleSelectCombobox
                disabled={busy || !choices?.workflows.length}
                value={selectedWorkflow ? draft.workflow : ''}
                options={choices?.workflows.map(item => ({ value: item.id, label: item.name })) ?? []}
                placeholder='Choose a workflow'
                onValueChange={id => dispatch({ type: 'select-workflow', id, workflows: choices?.workflows ?? [] })}
              />
            </FormField>
            <FormField
              layout='vertical'
              label={targetLabels[scope]}
              error={
                choices && draft.targetValue && !target
                  ? 'This target is unavailable. Choose another target.'
                  : undefined
              }
              required
              hint={choices && !targets.length ? 'No eligible targets are available.' : undefined}
            >
              <SingleSelectCombobox
                disabled={busy || !targets.length}
                value={target ? draft.targetValue : ''}
                options={targets.map(item => ({
                  value: targetOptionValue(item),
                  Artwork: item.kind === 'external' ? ExternalDeviceArtwork : undefined,
                  label: item.name,
                  group: item.kind === 'managed' ? inventoryLabels.managed : inventoryLabels.external
                }))}
                placeholder={
                  'Choose ' + (scope === 'external' ? 'a device' : 'an app' + (scope === 'all' ? ' or device' : ''))
                }
                onValueChange={targetValue => dispatch({ type: 'edit', fields: { targetValue } })}
              />
            </FormField>
            <FormField
              layout='vertical'
              label='Shortcut name'
              required
            >
              <Input
                value={draft.name}
                onChange={event => dispatch({ type: 'edit', fields: { name: event.target.value } })}
                required
                maxLength={60}
                disabled={busy}
                placeholder='Show shop card'
              />
            </FormField>
            <ShortcutInputsFieldset editor={editor} />
            {target?.kind === 'external' ? (
              <p className='text-sm text-foreground-muted'>
                The device needs a verified connection when you run this shortcut, unless you let workflows connect it.
              </p>
            ) : null}
            {target?.kind === 'managed' ? (
              <ShortcutManagedTargetFields
                editor={editor}
                canStart={canStart}
                canPinProfile={canPinProfile}
              />
            ) : null}
            <FormField
              layout='horizontal'
              label='Open viewer after success'
              description='Leave off to run silently and stay on this page.'
            >
              <Switch
                checked={draft.openViewer}
                disabled={busy}
                onCheckedChange={openViewer => dispatch({ type: 'edit', fields: { openViewer } })}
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
                  onClick={editor.askRemove}
                >
                  Remove
                </Button>
              ) : null}
              <Button
                type='button'
                variant='outline'
                disabled={busy}
                onClick={editor.requestClose}
              >
                Cancel
              </Button>
              <MutationButton
                type='submit'
                pending={busy && !confirm}
                pendingLabel='Saving…'
                disabled={!editor.canSave}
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
        onConfirm={() => void editor.remove()}
        onOpenChange={next => {
          if (!next) editor.cancelRemove()
        }}
      />
      <ConfirmMutationDialog
        open={confirm === 'discard'}
        title='Discard shortcut changes?'
        description='Your edits to this shortcut will be discarded.'
        confirmLabel='Discard'
        cancelLabel='Keep editing'
        tone='warning'
        onConfirm={editor.discard}
        onOpenChange={next => {
          if (!next) editor.keepEditing()
        }}
      />
    </>
  )
}
