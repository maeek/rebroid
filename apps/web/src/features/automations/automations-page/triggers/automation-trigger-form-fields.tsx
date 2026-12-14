'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { ApplicationProfileSelect } from '@/shared/ui/application-profile/application-profile-select'
import { WorkflowRunInputs } from '@/shared/ui/automation/workflow-run-inputs'
import { ScheduleEditor } from '@/shared/ui/schedule/schedule-editor'
import { SavedSecretField } from '../editor/saved-secret-field'
import { triggerApplicationOption } from './automation-trigger-resource-options'
import { AutomationTriggerTagPicker } from './automation-trigger-tag-picker'
import { appProfileMode, appProfileName, appSavedProfiles } from './automation-trigger-utils'
import type { TriggerApplication } from './automation-trigger-resource-options'
import type { TriggerFormState } from './automation-trigger-types'
import type { AutomationOption } from '@/shared/contracts/automation'
import type { AutomationTag } from '@rebroid/core/automation/definition'

type TriggerFormFieldsProps = {
  form: TriggerFormState
  saving: boolean
  onUpdateForm: (updater: (current: TriggerFormState) => TriggerFormState) => void
}

export function TriggerScheduleFields({ form, saving, onUpdateForm }: TriggerFormFieldsProps) {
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
        label='Enabled'
        field='enabled'
        description='Run automatically on this schedule.'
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
  applications,
  selectedApplication,
  onUpdateForm,
  onUpdateTargetApplication
}: TriggerFormFieldsProps & {
  baseline?: TriggerFormState | null
  applications: TriggerApplication[]
  selectedApplication?: TriggerApplication
  onUpdateTargetApplication: (targetDeviceId: string) => void
}) {
  return (
    <>
      <FormField
        label='Target device'
        field='targetDeviceId'
        className='wrap-anywhere'
        description={
          selectedApplication
            ? triggerApplicationOption(selectedApplication).description
            : 'Search by name, package, image, or ID.'
        }
        error={
          form.targetDeviceId && !selectedApplication
            ? 'This device is no longer available. Choose another device.'
            : undefined
        }
        layout='vertical'
        required
      >
        <SingleSelectCombobox
          options={applications.map(triggerApplicationOption)}
          value={form.targetDeviceId}
          disabled={saving}
          placeholder='Search devices'
          onValueChange={onUpdateTargetApplication}
        />
      </FormField>
      {selectedApplication &&
        (form.external ? (
          <p className='text-sm text-foreground-muted'>
            The device needs a verified connection when the schedule runs, unless you let workflows connect it.
          </p>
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
              savedProfiles={appSavedProfiles(selectedApplication)}
              selectedProfile={{
                mode: appProfileMode(selectedApplication),
                name: appProfileName(selectedApplication)
              }}
              onModeChange={profileMode => onUpdateForm(current => ({ ...current, profileMode }))}
              onNameChange={profileName => onUpdateForm(current => ({ ...current, profileName }))}
            />
            <FormField
              label='Start app if needed'
              field='startPolicy'
              description={
                form.startPolicy === 'start-if-needed'
                  ? 'Each scheduled run can start this app if it is stopped.'
                  : 'The app must already be running when the schedule fires.'
              }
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
          title='Obsolete text overrides'
          description={`This workflow no longer accepts text for ${obsoleteKeys.join(', ')}.`}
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
              Remove obsolete overrides
            </Button>
          }
        />
      )}
      {obsoleteSecretKeys.length > 0 && (
        <Notice
          tone='warning'
          title='Obsolete secret overrides'
          description={`This workflow no longer accepts a secret for ${obsoleteSecretKeys.join(', ')}.`}
          actions={
            <Button
              type='button'
              size='sm'
              variant='secondary'
              onClick={() => setConfirmSecretRemoval(true)}
            >
              Remove obsolete secrets
            </Button>
          }
        />
      )}
      <ConfirmMutationDialog
        open={confirmSecretRemoval}
        onOpenChange={setConfirmSecretRemoval}
        title='Remove obsolete secrets?'
        description={`Saving this schedule will delete the saved overrides for ${obsoleteSecretKeys.join(', ')}.`}
        confirmLabel='Remove secrets'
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
  return (
    <FormField
      label='Name'
      field='name'
      description='A recognizable name for this scheduled run.'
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
  return (
    <>
      <FormField
        label='Description'
        field='description'
        description='Describe when this workflow should run.'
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
