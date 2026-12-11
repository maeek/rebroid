'use client'

import { useState } from 'react'
import { IconDeviceFloppy, IconPlus } from '@tabler/icons-react'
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
import { Disclosure, DisclosureChevron, DisclosureSummary } from '@/components/ui/disclosure'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { ApplicationProfileSelect } from '@/shared/ui/application-profile/application-profile-select'
import { WorkflowRunInputs } from '@/shared/ui/automation/workflow-run-inputs'
import { ScheduleEditor } from '@/shared/ui/schedule/schedule-editor'
import { SavedSecretField } from '../editor/saved-secret-field'
import { triggerApplicationOption, triggerWorkflowOption } from './automation-trigger-resource-options'
import { AutomationTriggerTagPicker } from './automation-trigger-tag-picker'
import { appProfileMode, appProfileName, appSavedProfiles } from './automation-trigger-utils'
import type { TriggerApplication } from './automation-trigger-resource-options'
import type { TriggerFormState } from './automation-trigger-types'
import type { AutomationOption } from '@/shared/contracts/automation'
import type { AutomationTag } from '@rebroid/core/automation/definition'

export function AutomationTriggerFormDialog({
  applications,
  automations,
  tagSuggestions,
  form,
  baseline,
  open,
  onOpenChangeComplete,
  saving,
  selectedApplication,
  onOpenChange,
  onSave,
  onUpdateForm,
  onUpdateWorkflow,
  onUpdateTargetApplication,
  workflowFixed = false
}: {
  /** Opened from a workflow: hide the workflow picker and use one column. */
  workflowFixed?: boolean
  applications: TriggerApplication[]
  automations: AutomationOption[]
  tagSuggestions: AutomationTag[]
  form: TriggerFormState | null
  baseline?: TriggerFormState | null
  open: boolean
  onOpenChangeComplete: (open: boolean) => void
  saving: boolean
  selectedApplication?: TriggerApplication
  onOpenChange: (open: boolean) => void
  onSave: () => void
  onUpdateForm: (updater: (current: TriggerFormState) => TriggerFormState) => void
  onUpdateWorkflow: (automationId: string) => void
  onUpdateTargetApplication: (targetDeviceId: string) => void
}) {
  const [confirmSecretRemoval, setConfirmSecretRemoval] = useState(false)
  const selectedWorkflow = automations.find(automation => automation.id === form?.automationId)
  const validTarget = Boolean(selectedApplication && selectedWorkflow)
  const textInputs = selectedWorkflow?.inputs?.filter(input => input.type === 'text') ?? []
  const obsoleteKeys = selectedWorkflow
    ? Object.keys(form?.inputs ?? {}).filter(key => !textInputs.some(input => input.key === key))
    : []
  const obsoleteSecretKeys =
    form?.configuredSecrets?.filter(
      key =>
        selectedWorkflow &&
        form.secretChanges?.[key] !== null &&
        !selectedWorkflow.inputs?.some(input => input.key === key && input.type === 'secret')
    ) ?? []
  return (
    <FieldChangesProvider
      value={form}
      baseline={baseline}
    >
      <Dialog
        open={open}
        onOpenChangeComplete={onOpenChangeComplete}
        onOpenChange={nextOpen => {
          if (!saving) onOpenChange(nextOpen)
        }}
      >
        <DialogContent
          data-editor-dialog=''
          className={
            workflowFixed
              ? 'flex max-h-[85dvh] max-w-full flex-col overflow-hidden sm:max-w-xl'
              : 'flex max-w-full flex-col overflow-hidden sm:max-w-2xl lg:max-w-5xl xl:min-h-[min(42rem,85dvh)] xl:max-w-[96rem]'
          }
          showCloseButton={!saving}
        >
          <DialogHeader className='shrink-0 pr-6'>
            <DialogTitle>{form?.id ? 'Edit schedule' : 'New schedule'}</DialogTitle>
            <DialogDescription>
              {workflowFixed && selectedWorkflow
                ? `Run ${selectedWorkflow.name} at set times on a device.`
                : 'Choose a workflow, target device, and schedule.'}
            </DialogDescription>
          </DialogHeader>
          {form ? (
            <form
              className='flex min-h-0 min-w-0 grow flex-col gap-4'
              onSubmit={event => {
                event.preventDefault()
                if (!saving) onSave()
              }}
            >
              <div className='scrollbar-thin -mx-3 min-h-0 grow overflow-y-auto transform-gpu px-3 py-1'>
                {workflowFixed ? (
                  <fieldset
                    disabled={saving}
                    className='grid min-w-0 gap-6'
                  >
                    <div className='grid min-w-0 gap-4'>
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
                    </div>
                    <fieldset className='grid min-w-0 gap-4'>
                      <legend className='mb-4 text-sm font-medium'>Device</legend>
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
                            The device needs a verified connection when the schedule runs, unless you let workflows
                            connect it.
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
                    </fieldset>
                    <div className='grid min-w-0 gap-4 empty:hidden'>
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
                    </div>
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
                    <Disclosure className='group min-w-0'>
                      <DisclosureSummary className='touch-control flex min-h-9 cursor-pointer list-none items-center gap-2 text-sm text-foreground-muted hover:text-foreground'>
                        <DisclosureChevron
                          direction='right'
                          className='size-4'
                        />
                        Description and tags
                      </DisclosureSummary>
                      <div className='grid gap-4 pt-3'>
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
                            onChange={event =>
                              onUpdateForm(current => ({ ...current, description: event.target.value }))
                            }
                          />
                        </FormField>
                        <AutomationTriggerTagPicker
                          suggestions={tagSuggestions}
                          value={form.tags}
                          disabled={saving}
                          onChange={tags => onUpdateForm(current => ({ ...current, tags }))}
                        />
                      </div>
                    </Disclosure>
                  </fieldset>
                ) : (
                  <fieldset
                    disabled={saving}
                    className='grid min-w-0 items-start gap-x-form-column gap-y-6 lg:grid-cols-2 xl:grid-cols-3'
                  >
                    <fieldset className='grid min-w-0 gap-4'>
                      <legend className='mb-4 text-sm font-medium'>Schedule details</legend>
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
                    </fieldset>
                    <fieldset className='grid min-w-0 gap-4'>
                      <legend className='mb-4 text-sm font-medium'>Workflow and target</legend>
                      <FormField
                        label='Workflow'
                        field='automationId'
                        className='wrap-anywhere'
                        description={
                          selectedWorkflow
                            ? triggerWorkflowOption(selectedWorkflow).description
                            : 'Search by name, description, ID, or tag.'
                        }
                        error={
                          form.automationId && !selectedWorkflow
                            ? 'This workflow is no longer available. Choose another workflow.'
                            : undefined
                        }
                        layout='vertical'
                        required
                      >
                        <SingleSelectCombobox
                          options={automations.map(triggerWorkflowOption)}
                          value={form.automationId}
                          disabled={saving}
                          placeholder='Search workflows'
                          onValueChange={onUpdateWorkflow}
                        />
                      </FormField>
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
                            The device needs a verified connection when the schedule runs, unless you let workflows
                            connect it.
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
                    </fieldset>
                    <div className='grid min-w-0 gap-x-form-column gap-y-4 lg:col-span-2 lg:grid-cols-2 xl:col-span-1 xl:grid-cols-1'>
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
                    </div>
                  </fieldset>
                )}
              </div>
              {selectedWorkflow && selectedApplication && form.enabled && (
                <p className='text-sm text-foreground-muted'>
                  This schedule will run {selectedWorkflow.name} on {selectedApplication.name}.
                </p>
              )}
              <DialogFooter className='shrink-0'>
                <Button
                  type='button'
                  variant='secondary'
                  disabled={saving}
                  onClick={() => onOpenChange(false)}
                >
                  Cancel
                </Button>
                <MutationButton
                  type='submit'
                  pending={saving}
                  pendingLabel={form.id ? 'Saving…' : 'Creating…'}
                  disabled={form.name.trim().length < 2 || !validTarget}
                >
                  {form.id ? <IconDeviceFloppy className='size-4' /> : <IconPlus className='size-4' />}
                  {form.id ? 'Save changes' : 'Create schedule'}
                </MutationButton>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
    </FieldChangesProvider>
  )
}
