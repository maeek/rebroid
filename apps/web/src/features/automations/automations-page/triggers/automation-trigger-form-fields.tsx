'use client'

import { useState } from 'react'
import { machineTypeTargets, type WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import {
  workflowMachineKey,
  workflowMachineKinds,
  workflowMachineType
} from '@/shared/model/workflows/workflow-machine'
import { ApplicationProfileSelect } from '@/shared/ui/application-profile/application-profile-select'
import { WorkflowRunInputs } from '@/shared/ui/automation/workflow-run-inputs'
import { ScheduleEditor } from '@/shared/ui/schedule/schedule-editor'
import { SavedSecretField } from '../editor/saved-secret-field'
import { NoMachines, WorkflowMachineField } from '../shared/workflow-target-field'
import { AutomationTriggerTagPicker } from './automation-trigger-tag-picker'
import { appProfileMode, appProfileName, appSavedProfiles } from './automation-trigger-utils'
import type { ScheduleMachine, TriggerFormState } from './automation-trigger-types'
import type { AutomationOption } from '@/shared/contracts/automation'
import type { AutomationTag } from '@rebroid/core/automation/definition'

type TriggerFormFieldsProps = {
  form: TriggerFormState
  saving: boolean
  onUpdateForm: (updater: (current: TriggerFormState) => TriggerFormState) => void
}

export function TriggerScheduleFields({ form, saving, onUpdateForm }: TriggerFormFieldsProps) {
  const t = useTranslations('automationTriggers.fields')
  return (
    <>
      <ScheduleEditor
        enabled={form.enabled}
        schedule={form.schedule}
        onScheduleChange={patch =>
          onUpdateForm(current => ({ ...current, schedule: { ...current.schedule, ...patch } }))
        }
      />
      <FormField
        label={t('enabled')}
        field='enabled'
        description={t('enabledDescription')}
        layout='horizontal'
      >
        <Switch
          disabled={saving}
          checked={form.enabled}
          onCheckedChange={enabled => onUpdateForm(current => ({ ...current, enabled }))}
        />
      </FormField>
    </>
  )
}

export function TriggerTargetFields({
  form,
  baseline,
  saving,
  machines,
  unreadTypes,
  selectedMachine,
  selectedWorkflow,
  onUpdateForm,
  onUpdateMachine
}: TriggerFormFieldsProps & {
  baseline?: TriggerFormState | null
  machines: readonly ScheduleMachine[]
  unreadTypes: readonly WorkflowMachineType[]
  selectedMachine?: ScheduleMachine
  selectedWorkflow?: AutomationOption
  onUpdateMachine: (machineKey: string) => void
}) {
  const t = useTranslations('automationTriggers.fields')
  const tField = useTranslations('automationWorkflows.targetField')
  const router = useRouter()
  const type = selectedWorkflow && workflowMachineType(selectedWorkflow)
  const fits = !selectedMachine || workflowMachineKinds[selectedMachine.kind].type === type
  const targetError = () => {
    if (!type || !form.target) return undefined
    if (machineTypeTargets[type] !== form.target.kind) return t('targetWrongType', { type })
    if (selectedMachine?.unowned) return tField('noOwner')
    if (selectedMachine || unreadTypes.includes(type)) return undefined
    return t('targetMissing')
  }
  const hint = () => {
    const missing =
      type === 'docker' && fits && selectedMachine && !('containerId' in selectedMachine) && !unreadTypes.includes(type)
    if (missing) return `${t('containerMissing')} ${t('containerByName')}`
    if (type === 'docker') return t('containerByName')
    return fits ? selectedMachine?.description : undefined
  }
  const app = fits ? selectedMachine?.app : undefined
  return (
    <>
      <WorkflowMachineField
        machines={machines}
        type={type}
        value={selectedMachine && fits ? workflowMachineKey(selectedMachine) : ''}
        onValueChange={onUpdateMachine}
        unreadTypes={unreadTypes}
        onRetry={() => router.refresh()}
        field='target'
        description={hint()}
        error={targetError()}
        disabled={saving}
        empty={<NoMachines type={type} />}
      />
      {app &&
        (form.external ? (
          <p className='text-sm text-foreground-muted'>{t('externalNote')}</p>
        ) : (
          <>
            <ApplicationProfileSelect
              modified={
                baseline
                  ? form.profileMode !== baseline.profileMode ||
                    (form.profileMode === 'persistent' && form.profileName !== baseline.profileName)
                  : undefined
              }
              disabled={saving}
              mode={form.profileMode}
              name={form.profileName}
              savedProfiles={appSavedProfiles(app)}
              selectedProfile={{
                mode: appProfileMode(app),
                name: appProfileName(app)
              }}
              onModeChange={profileMode => onUpdateForm(current => ({ ...current, profileMode }))}
              onNameChange={profileName => onUpdateForm(current => ({ ...current, profileName }))}
            />
            <FormField
              label={t('startIfNeeded')}
              field='startPolicy'
              description={form.startPolicy === 'start-if-needed' ? t('startIfNeededOn') : t('startIfNeededOff')}
              layout='horizontal'
            >
              <Switch
                checked={form.startPolicy === 'start-if-needed'}
                onCheckedChange={checked =>
                  onUpdateForm(current => ({
                    ...current,
                    startPolicy: checked ? 'start-if-needed' : 'require-running'
                  }))
                }
              />
            </FormField>
          </>
        ))}
    </>
  )
}

/** The workflow's text and secret inputs, with cleanup for overrides the workflow no longer accepts. */
export function TriggerInputFields({
  form,
  selectedWorkflow,
  onUpdateForm
}: Omit<TriggerFormFieldsProps, 'saving'> & { selectedWorkflow?: AutomationOption }) {
  const t = useTranslations('automationTriggers.fields')
  const [confirmSecretRemoval, setConfirmSecretRemoval] = useState(false)
  const textInputs = selectedWorkflow?.inputs?.filter(input => input.type === 'text') ?? []
  const obsoleteKeys = selectedWorkflow
    ? Object.keys(form.inputs ?? {}).filter(key => !textInputs.some(input => input.key === key))
    : []
  const obsoleteSecretKeys =
    form.configuredSecrets?.filter(
      key =>
        selectedWorkflow &&
        form.secretChanges?.[key] !== null &&
        !selectedWorkflow.inputs?.some(input => input.key === key && input.type === 'secret')
    ) ?? []
  return (
    <>
      {obsoleteKeys.length > 0 && (
        <Notice
          tone='warning'
          title={t('obsoleteTextTitle')}
          description={t('obsoleteTextDescription', { keys: obsoleteKeys.join(', ') })}
          actions={
            <Button
              type='button'
              size='sm'
              variant='secondary'
              onClick={() =>
                onUpdateForm(current => {
                  const inputs = { ...current.inputs }
                  for (const key of obsoleteKeys) delete inputs[key]
                  return { ...current, inputs }
                })
              }
            >
              {t('removeObsoleteText')}
            </Button>
          }
        />
      )}
      {obsoleteSecretKeys.length > 0 && (
        <Notice
          tone='warning'
          title={t('obsoleteSecretTitle')}
          description={t('obsoleteSecretDescription', { keys: obsoleteSecretKeys.join(', ') })}
          actions={
            <Button
              type='button'
              size='sm'
              variant='secondary'
              onClick={() => setConfirmSecretRemoval(true)}
            >
              {t('removeObsoleteSecrets')}
            </Button>
          }
        />
      )}
      <ConfirmMutationDialog
        open={confirmSecretRemoval}
        onOpenChange={setConfirmSecretRemoval}
        title={t('removeSecretsTitle')}
        description={t('removeSecretsDescription', { keys: obsoleteSecretKeys.join(', ') })}
        confirmLabel={t('removeSecretsConfirm')}
        onConfirm={() => {
          onUpdateForm(current => {
            const secretChanges = { ...current.secretChanges }
            for (const key of obsoleteSecretKeys) secretChanges[key] = null
            return { ...current, secretChanges }
          })
          setConfirmSecretRemoval(false)
        }}
      />
      <WorkflowRunInputs
        inputs={textInputs}
        values={form.inputs ?? {}}
        onChange={inputs => onUpdateForm(current => ({ ...current, inputs }))}
      />
      {selectedWorkflow?.inputs
        ?.filter(input => input.type === 'secret')
        .map(input => (
          <SavedSecretField
            key={input.key}
            label={input.key}
            saved={form.configuredSecrets?.includes(input.key) === true}
            inherited={selectedWorkflow.configuredSecrets?.includes(input.key)}
            change={form.secretChanges?.[input.key]}
            onChange={value =>
              onUpdateForm(current => {
                const secretChanges = { ...current.secretChanges }
                if (value === undefined) delete secretChanges[input.key]
                else secretChanges[input.key] = value
                return { ...current, secretChanges }
              })
            }
          />
        ))}
    </>
  )
}

export function TriggerNameField({ form, onUpdateForm }: Omit<TriggerFormFieldsProps, 'saving'>) {
  const t = useTranslations('automationTriggers.fields')
  return (
    <FormField
      label={t('name')}
      field='name'
      description={t('nameDescription')}
      layout='vertical'
      required
    >
      <Input
        value={form.name}
        required
        minLength={2}
        maxLength={120}
        onChange={event => onUpdateForm(current => ({ ...current, name: event.target.value }))}
      />
    </FormField>
  )
}

export function TriggerDescriptionFields({
  form,
  saving,
  tagSuggestions,
  onUpdateForm
}: TriggerFormFieldsProps & { tagSuggestions: AutomationTag[] }) {
  const t = useTranslations('automationTriggers.fields')
  return (
    <>
      <FormField
        label={t('description')}
        field='description'
        description={t('descriptionHint')}
        layout='vertical'
      >
        <Textarea
          value={form.description}
          rows={2}
          maxLength={2000}
          onChange={event => onUpdateForm(current => ({ ...current, description: event.target.value }))}
        />
      </FormField>
      <AutomationTriggerTagPicker
        suggestions={tagSuggestions}
        value={form.tags}
        disabled={saving}
        onChange={tags => onUpdateForm(current => ({ ...current, tags }))}
      />
    </>
  )
}
