'use client'

import { IconDeviceFloppy, IconPlus } from '@tabler/icons-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { Disclosure, DisclosureChevron, DisclosureSummary } from '@/components/ui/disclosure'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { FormField } from '@/components/ui/form-field'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import {
  TriggerDescriptionFields,
  TriggerInputFields,
  TriggerNameField,
  TriggerScheduleFields,
  TriggerTargetFields
} from './automation-trigger-form-fields'
import { triggerWorkflowOption } from './automation-trigger-resource-options'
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
  const selectedWorkflow = automations.find(automation => automation.id === form?.automationId)
  const validTarget = Boolean(selectedApplication && selectedWorkflow)
  const fieldProps = { saving, onUpdateForm }
  const targetProps = { ...fieldProps, baseline, applications, selectedApplication, onUpdateTargetApplication }
  const inputProps = { selectedWorkflow, onUpdateForm }
  const descriptionProps = { ...fieldProps, tagSuggestions }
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
                      <TriggerScheduleFields
                        form={form}
                        {...fieldProps}
                      />
                    </div>
                    <fieldset className='grid min-w-0 gap-4'>
                      <legend className='mb-4 text-sm font-medium'>Device</legend>
                      <TriggerTargetFields
                        form={form}
                        {...targetProps}
                      />
                    </fieldset>
                    <div className='grid min-w-0 gap-4 empty:hidden'>
                      <TriggerInputFields
                        form={form}
                        {...inputProps}
                      />
                    </div>
                    <TriggerNameField
                      form={form}
                      {...fieldProps}
                    />
                    <Disclosure className='group min-w-0'>
                      <DisclosureSummary className='touch-control flex min-h-9 cursor-pointer list-none items-center gap-2 text-sm text-foreground-muted hover:text-foreground'>
                        <DisclosureChevron
                          direction='right'
                          className='size-4'
                        />
                        Description and tags
                      </DisclosureSummary>
                      <div className='grid gap-4 pt-3'>
                        <TriggerDescriptionFields
                          form={form}
                          {...descriptionProps}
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
                      <TriggerNameField
                        form={form}
                        {...fieldProps}
                      />
                      <TriggerDescriptionFields
                        form={form}
                        {...descriptionProps}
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
                      <TriggerTargetFields
                        form={form}
                        {...targetProps}
                      />
                    </fieldset>
                    <div className='grid min-w-0 gap-x-form-column gap-y-4 lg:col-span-2 lg:grid-cols-2 xl:col-span-1 xl:grid-cols-1'>
                      <TriggerInputFields
                        form={form}
                        {...inputProps}
                      />
                      <TriggerScheduleFields
                        form={form}
                        {...fieldProps}
                      />
                    </div>
                  </fieldset>
                )}
              </div>
              {selectedWorkflow && selectedApplication && form.enabled && (
                <p className='text-sm text-foreground-muted'>
                  This schedule will run {selectedWorkflow.name} on {selectedApplication.name}.
                </p>
              )}
              <DialogActions
                className='shrink-0'
                onCancel={() => onOpenChange(false)}
                submitLabel={
                  <>
                    {form.id ? <IconDeviceFloppy className='size-4' /> : <IconPlus className='size-4' />}
                    {form.id ? 'Save changes' : 'Create schedule'}
                  </>
                }
                pending={saving}
                pendingLabel={form.id ? 'Saving…' : 'Creating…'}
                disabled={form.name.trim().length < 2 || !validTarget}
              />
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
    </FieldChangesProvider>
  )
}
