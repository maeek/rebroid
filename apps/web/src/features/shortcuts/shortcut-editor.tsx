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
import { ExternalDeviceArtwork } from '@/shared/ui/app-icon/external-device-artwork'
import { DevicesOnlyNotice } from '@/shared/ui/automation/devices-only-notice'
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

export function ShortcutEditor({ canStart, canPinProfile, finalFocus, onClose, ...options }: Props) {
  const t = useTranslations('shortcuts.editor')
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
            <DialogTitle>{shortcut ? t('editTitle') : t('newTitle')}</DialogTitle>
            <DialogDescription>{t('description')}</DialogDescription>
          </DialogHeader>
          <form
            className='grid gap-5'
            onSubmit={event => void editor.save(event)}
          >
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
            <DevicesOnlyNotice workflow={selectedWorkflow} />
            <FormField
              layout='vertical'
              label={t(`target.${scope}`)}
              error={choices && draft.targetValue && !target ? t('targetUnavailable') : undefined}
              required
              hint={choices && !targets.length ? t('noTargets') : undefined}
            >
              <SingleSelectCombobox
                disabled={busy || !targets.length}
                value={target ? draft.targetValue : ''}
                options={targets.map(item => ({
                  value: targetOptionValue(item),
                  Artwork: item.kind === 'external' ? ExternalDeviceArtwork : undefined,
                  label: item.name,
                  group: item.kind === 'managed' ? t('virtualDevices') : t('externalDevices')
                }))}
                placeholder={t(`chooseTarget.${scope}`)}
                onValueChange={targetValue => dispatch({ type: 'edit', fields: { targetValue } })}
              />
            </FormField>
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
            {target?.kind === 'external' ? (
              <p className='text-sm text-foreground-muted'>{t('externalConnection')}</p>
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
              label={t('openViewer')}
              description={t('openViewerDescription')}
            >
              <Switch
                checked={draft.openViewer}
                disabled={busy}
                onCheckedChange={openViewer => dispatch({ type: 'edit', fields: { openViewer } })}
              />
            </FormField>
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
