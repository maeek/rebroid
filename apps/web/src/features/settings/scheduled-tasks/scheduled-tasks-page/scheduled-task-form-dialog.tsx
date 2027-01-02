'use client'

import { IconDeviceFloppy, IconPlus } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { NumberInput } from '@/components/ui/number-input'
import { Section } from '@/components/ui/section'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { Switch } from '@/components/ui/switch'
import {
  actionFollowsCleanUpSettings,
  actionNeedsMachine,
  defaultRetentionDaysFor,
  groupByCapability,
  machineRefOf,
  retentionActionFor,
  taskHostsOf
} from '@/features/settings/scheduled-tasks/scheduled-tasks-page/schedule-utils'
import { ScheduledTaskHostsField } from '@/features/settings/scheduled-tasks/scheduled-tasks-page/scheduled-task-hosts-field'
import { ScheduledTaskMachineField } from '@/features/settings/scheduled-tasks/scheduled-tasks-page/scheduled-task-machine-field'
import {
  ScheduledTaskPlaceNote,
  useTellsPlaces
} from '@/features/settings/scheduled-tasks/scheduled-tasks-page/scheduled-task-place'
import { useScheduledTasksControllerContext } from '@/features/settings/scheduled-tasks/scheduled-tasks-page/scheduled-tasks-context'
import { featurePresentations } from '@/shared/capabilities'
import { pagePath } from '@/shared/navigation/path'
import { ResourceLink } from '@/shared/ui/resource-link'
import { ScheduleEditor } from '@/shared/ui/schedule/schedule-editor'

export const ScheduledTaskFormDialog = () => {
  const t = useTranslations('settingsScheduledTasks.form')
  const tFeatures = useTranslations('platformFeatures.names')
  const tTable = useTranslations('settingsScheduledTasks.table')
  const {
    actionByType,
    closeForm,
    dockerHosts,
    form,
    baselineForm,
    isFormOpen,
    isSaving,
    setForm,
    submitForm,
    updateSchedule
  } = useScheduledTasksControllerContext()
  const isEditing = Boolean(form.id)
  const isEditingPredefined = form.kind === 'predefined'
  const retentionAction = retentionActionFor(form.actionType)
  const needsMachine = actionNeedsMachine(form.actionType)
  const machine = machineRefOf(form.payload)
  const baselineMachine = machineRefOf(baselineForm.payload)
  const action = actionByType.get(form.actionType)
  const hosts = action?.runsOn === 'docker-hosts' ? taskHostsOf(form.payload, action) : undefined
  const tellsPlaces = useTellsPlaces()
  // A choice from when there were more agents can still be changed.
  const choosesHosts = hosts !== undefined && (tellsPlaces || form.payload?.hosts !== undefined)

  return (
    <FieldChangesProvider
      value={form}
      baseline={form.id ? baselineForm : undefined}
    >
      <FormDialog
        open={isFormOpen}
        onOpenChange={closeForm}
        size='2xl'
        editor
        title={isEditing ? t('editTitle') : t('newTitle')}
        description={isEditing ? t('editDescription') : t('newDescription')}
      >
        <DialogForm
          browserValidation
          submitLabel={
            <>
              {isEditing ? <IconDeviceFloppy className='size-4' /> : <IconPlus className='size-4' />}
              {isEditing ? t('save') : t('create')}
            </>
          }
          pendingLabel={isEditing ? t('saving') : t('creating')}
          submitDisabled={form.name.trim().length < 2 || (needsMachine && !machine) || hosts?.length === 0}
          pending={isSaving}
          onSubmit={() => void submitForm()}
        >
          <div className='grid gap-6'>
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
                  description={action?.description}
                >
                  <SingleSelectCombobox
                    value={form.actionType}
                    disabled={isEditingPredefined}
                    placeholder={t('actionPlaceholder')}
                    options={groupByCapability([...actionByType.values()], action => action.capability).map(action => ({
                      value: action.type,
                      label: action.label,
                      group: action.capability
                        ? tFeatures(featurePresentations[action.capability].name)
                        : tTable('otherFeature')
                    }))}
                    onValueChange={actionType => setForm(current => ({ ...current, actionType, payload: {} }))}
                  />
                </FormField>
                {choosesHosts ? (
                  <ScheduledTaskHostsField
                    hosts={dockerHosts}
                    value={hosts}
                    modified={
                      Boolean(form.id) &&
                      JSON.stringify(hosts) !== JSON.stringify(taskHostsOf(baselineForm.payload, action ?? {}))
                    }
                    onChange={chosen => setForm(current => ({ ...current, payload: { hosts: chosen } }))}
                  />
                ) : (
                  <ScheduledTaskPlaceNote
                    action={action}
                    payload={form.payload}
                    hosts={dockerHosts}
                  />
                )}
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
            {actionFollowsCleanUpSettings(form.actionType) ? (
              <p className='text-sm text-foreground-muted'>
                {t('cleanUpRules')}{' '}
                <ResourceLink href={pagePath('/admin/docker/clean-up')}>{t('cleanUpLink')}</ResourceLink>
              </p>
            ) : null}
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
          </div>
        </DialogForm>
      </FormDialog>
    </FieldChangesProvider>
  )
}
