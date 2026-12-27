'use client'

import { IconDeviceFloppy, IconPlus } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { NumberInput } from '@/components/ui/number-input'
import { Section } from '@/components/ui/section'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { Switch } from '@/components/ui/switch'
import { Visible } from '@/components/ui/visible'
import {
  actionNeedsDanglingOnly,
  actionNeedsMachine,
  defaultRetentionDaysFor,
  groupByCapability,
  machineRefOf,
  retentionActionFor
} from '@/features/settings/scheduled-tasks/scheduled-tasks-page/schedule-utils'
import { ScheduledTaskMachineField } from '@/features/settings/scheduled-tasks/scheduled-tasks-page/scheduled-task-machine-field'
import { useScheduledTasksControllerContext } from '@/features/settings/scheduled-tasks/scheduled-tasks-page/scheduled-tasks-context'
import { featurePresentations } from '@/shared/capabilities'
import { ScheduleEditor } from '@/shared/ui/schedule/schedule-editor'

export const ScheduledTaskFormDialog = () => {
  const t = useTranslations('settingsScheduledTasks.form')
  const tFeatures = useTranslations('platformFeatures.names')
  const { actionByType, closeForm, form, baselineForm, isFormOpen, isSaving, setForm, submitForm, updateSchedule } =
    useScheduledTasksControllerContext()
  const isEditing = Boolean(form.id)
  const isEditingPredefined = form.kind === 'predefined'
  const retentionAction = retentionActionFor(form.actionType)
  const needsMachine = actionNeedsMachine(form.actionType)
  const machine = machineRefOf(form.payload)
  const baselineMachine = machineRefOf(baselineForm.payload)

  return (
    <FieldChangesProvider
      value={form}
      baseline={form.id ? baselineForm : undefined}
    >
      <Dialog
        open={isFormOpen}
        onOpenChange={closeForm}
      >
        <DialogContent
          data-editor-dialog=''
          className='sm:max-w-2xl'
        >
          <DialogHeader>
            <DialogTitle>{isEditing ? t('editTitle') : t('newTitle')}</DialogTitle>
            <DialogDescription>{isEditing ? t('editDescription') : t('newDescription')}</DialogDescription>
          </DialogHeader>
          <form
            className='grid gap-6'
            onSubmit={event => {
              event.preventDefault()
              void submitForm()
            }}
          >
            <Section
              title={t('detailsTitle')}
              surface='plain'
              headingSpacing='compact'
            >
              <div className='grid gap-4'>
                <FormField
                  label={t('name')}
                  field='name'
                  layout='vertical'
                  controlId='scheduled-task-name'
                  required
                >
                  <Input
                    value={form.name}
                    disabled={isEditingPredefined}
                    placeholder={t('namePlaceholder')}
                    onChange={event => setForm(current => ({ ...current, name: event.target.value }))}
                  />
                </FormField>
                <FormField
                  label={t('action')}
                  field='actionType'
                  layout='vertical'
                  controlId='scheduled-task-action'
                  description={actionByType.get(form.actionType)?.description}
                >
                  <SingleSelectCombobox
                    value={form.actionType}
                    disabled={isEditingPredefined}
                    placeholder={t('actionPlaceholder')}
                    options={groupByCapability([...actionByType.values()], action => action.capability).map(action => ({
                      value: action.type,
                      label: action.label,
                      group: tFeatures(featurePresentations[action.capability].name)
                    }))}
                    onValueChange={actionType => setForm(current => ({ ...current, actionType, payload: {} }))}
                  />
                </FormField>
                {needsMachine ? (
                  <ScheduledTaskMachineField
                    value={machine}
                    modified={Boolean(form.id) && machine?.uuid !== baselineMachine?.uuid}
                    onChange={ref => setForm(current => ({ ...current, payload: ref }))}
                  />
                ) : null}
                <FormField
                  layout='vertical'
                  label={t('enabled')}
                  field='enabled'
                  controlId='scheduled-task-enabled'
                  description={t('enabledDescription')}
                >
                  <Switch
                    checked={form.enabled ?? true}
                    onCheckedChange={enabled => setForm(current => ({ ...current, enabled }))}
                  />
                </FormField>
              </div>
            </Section>
            <ScheduleEditor
              enabled={form.enabled ?? true}
              schedule={form.schedule}
              onScheduleChange={updateSchedule}
            />
            <Visible when={actionNeedsDanglingOnly(form.actionType)}>
              <FormField
                layout='vertical'
                label={t('danglingOnly')}
                modified={
                  Boolean(form.id) &&
                  (form.payload?.danglingOnly ?? true) !== (baselineForm.payload?.danglingOnly ?? true)
                }
                controlId='scheduled-task-dangling-only'
              >
                <Switch
                  checked={form.payload?.danglingOnly ?? true}
                  onCheckedChange={checked =>
                    setForm(current => ({
                      ...current,
                      payload: { ...current.payload, danglingOnly: checked }
                    }))
                  }
                />
              </FormField>
            </Visible>
            {retentionAction ? (
              <FormField
                label={t(`retention.${retentionAction}`)}
                modified={
                  Boolean(form.id) &&
                  (form.payload?.retentionDays ?? defaultRetentionDaysFor(form.actionType)) !==
                    (baselineForm.payload?.retentionDays ?? defaultRetentionDaysFor(baselineForm.actionType))
                }
                description={form.actionType === 'clean_workflow_history' ? t('workflowHistoryDescription') : undefined}
                layout='vertical'
                controlId='scheduled-task-retention-days'
              >
                <NumberInput
                  unit={t('days')}
                  min={1}
                  max={3650}
                  value={form.payload?.retentionDays ?? defaultRetentionDaysFor(form.actionType)}
                  onChange={event =>
                    setForm(current => ({
                      ...current,
                      payload: { ...current.payload, retentionDays: Number(event.target.value) }
                    }))
                  }
                />
              </FormField>
            ) : null}
            <DialogActions
              onCancel={() => closeForm(false)}
              disabled={form.name.trim().length < 2 || (needsMachine && !machine)}
              pending={isSaving}
              pendingLabel={isEditing ? t('saving') : t('creating')}
              submitLabel={
                <>
                  {isEditing ? <IconDeviceFloppy className='size-4' /> : <IconPlus className='size-4' />}
                  {isEditing ? t('save') : t('create')}
                </>
              }
            />
          </form>
        </DialogContent>
      </Dialog>
    </FieldChangesProvider>
  )
}
