'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { Switch } from '@/components/ui/switch'
import { machineTarget, workflowMachineKey } from '@/shared/model/workflows/workflow-machine'
import { AssistantHint } from '@/shared/ui/automation/assistant-mark'
import { useMachineIssue } from '@/shared/ui/automation/use-machine-issue'
import { WorkflowDataLossList } from '@/shared/ui/automation/workflow-data-loss'
import { NoMachines, WorkflowMachineField } from '@/shared/ui/automation/workflow-target-field'
import { noScreens, openLabels, screenOf, type OpenableScreens } from './shortcut-draft'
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
  openable?: OpenableScreens
  finalFocus: () => HTMLElement | null
  onClose: () => void
  onSave: (shortcut: WorkflowShortcut) => void
  onRemove?: (id: string) => void
}

export function ShortcutEditor({
  canStart,
  canPinProfile,
  openable = noScreens,
  finalFocus,
  onClose,
  ...options
}: Props) {
  const t = useTranslations('shortcuts.editor')
  const editor = useShortcutEditor({ ...options, openable })
  const machineIssue = useMachineIssue()
  const { shortcut } = options
  const {
    draft,
    dispatch,
    options: choices,
    optionsError,
    type,
    machine,
    selectedWorkflow,
    error,
    busy,
    confirm
  } = editor
  const screen = screenOf(type, openable)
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
            <DialogTitle>{shortcut ? t('editTitle') : t('newTitle')}</DialogTitle>
            <DialogDescription>{t('description')}</DialogDescription>
          </DialogHeader>
          <form
            className='grid gap-5'
            onSubmit={event => void editor.save(event)}
          >
            {shortcut?.changedByAssistant ? <AssistantHint of='shortcut' /> : null}
            {optionsError ? (
              <Notice
                tone='warning'
                title={t('choicesUnavailable')}
                description={optionsError}
                retry={{
                  onRetry: editor.retryOptions,
                  label: t('retry'),
                  variant: 'outline',
                  size: 'sm',
                  placement: 'body'
                }}
              />
            ) : null}
            {!choices && !optionsError ? (
              <span
                role='status'
                className='text-sm text-foreground-muted'
              >
                {t('loadingChoices')}
              </span>
            ) : null}
            <FormField
              layout='vertical'
              label={t('workflow')}
              error={choices && draft.workflow && !selectedWorkflow ? t('workflowUnavailable') : undefined}
              required
              hint={choices && !choices.workflows.length ? t('noWorkflows') : undefined}
            >
              <SingleSelectCombobox
                disabled={busy || !choices?.workflows.length}
                value={selectedWorkflow ? draft.workflow : ''}
                options={choices?.workflows.map(item => ({ value: item.id, label: item.name })) ?? []}
                placeholder={t('chooseWorkflow')}
                onValueChange={id => dispatch({ type: 'select-workflow', id, workflows: choices?.workflows ?? [] })}
              />
            </FormField>
            {choices && !editor.withoutMachine && (
              <WorkflowMachineField
                type={type}
                machines={editor.machines}
                missing={choices.missing}
                value={machine ? workflowMachineKey(machine) : ''}
                error={machineIssue({
                  type,
                  target: draft.machine && machineTarget(draft.machine),
                  machine: editor.chosen,
                  missing: choices.missing
                })}
                disabled={busy}
                onValueChange={editor.chooseMachine}
                onRetry={editor.retryOptions}
                empty={<NoMachines type={type} />}
              />
            )}
            <FormField
              layout='vertical'
              label={t('name')}
              required
            >
              <Input
                value={draft.name}
                onChange={event => dispatch({ type: 'edit', fields: { name: event.target.value } })}
                required
                maxLength={60}
                disabled={busy}
                placeholder={t('namePlaceholder')}
              />
            </FormField>
            <ShortcutInputsFieldset editor={editor} />
            <WorkflowDataLossList losesData={selectedWorkflow?.losesData} />
            {machine?.kind === 'external' ? (
              <p className='text-sm text-foreground-muted'>{t('externalConnection')}</p>
            ) : null}
            {machine?.kind === 'managed' ? (
              <ShortcutManagedTargetFields
                editor={editor}
                canStart={canStart}
                canPinProfile={canPinProfile}
              />
            ) : null}
            {screen && (
              <FormField
                layout='horizontal'
                label={t(openLabels[screen])}
                description={t('openViewerDescription')}
              >
                <Switch
                  checked={draft.openViewer}
                  disabled={busy}
                  onCheckedChange={openViewer => dispatch({ type: 'edit', fields: { openViewer } })}
                />
              </FormField>
            )}
            {error && confirm !== 'remove' ? <Notice tone='danger'>{error}</Notice> : null}
            <DialogActions
              leading={
                shortcut ? (
                  <Button
                    type='button'
                    variant='danger-ghost'
                    className='me-auto'
                    disabled={busy}
                    onClick={editor.askRemove}
                  >
                    {t('remove')}
                  </Button>
                ) : null
              }
              cancelVariant='outline'
              cancelDisabled={busy}
              onCancel={editor.requestClose}
              pending={busy && !confirm}
              pendingLabel={t('saving')}
              disabled={!editor.canSave}
              submitLabel={t('save')}
            />
          </form>
        </DialogContent>
      </Dialog>
      <ConfirmMutationDialog
        open={confirm === 'remove'}
        title={t('removeTitle', { name: shortcut?.name ?? '' })}
        description={t('removeDescription')}
        confirmLabel={t('removeConfirm')}
        pendingLabel={t('removing')}
        pending={busy}
        error={error}
        onConfirm={() => void editor.remove()}
        onOpenChange={next => {
          if (!next) editor.cancelRemove()
        }}
      />
      <ConfirmMutationDialog
        open={confirm === 'discard'}
        title={t('discardTitle')}
        description={t('discardDescription')}
        confirmLabel={t('discard')}
        cancelLabel={t('keepEditing')}
        tone='warning'
        onConfirm={editor.discard}
        onOpenChange={next => {
          if (!next) editor.keepEditing()
        }}
      />
    </>
  )
}
