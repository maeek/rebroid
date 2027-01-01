'use client'

import { machineTypeTargets } from '@rebroid/core/automation/machine-types'
import { IconDeviceFloppy, IconPlus } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { DialogHeader } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { Disclosure, DisclosureChevron, DisclosureSummary } from '@/components/ui/disclosure'
import { FieldChangesProvider, fieldValuesEqual } from '@/components/ui/field-changes'
import { FormField } from '@/components/ui/form-field'
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { workflowMachineType } from '@/shared/model/workflows/workflow-machine'
import { AssistantHint } from '@/shared/ui/automation/assistant-mark'
import { hasPickedObjects } from '@/shared/ui/automation/resource-input-field'
import { WorkflowDataLossList } from '@/shared/ui/automation/workflow-data-loss'
import { canRunOnMachine } from '@/shared/ui/automation/workflow-target-field'
import { PlanProblems, usePlanProblems } from '../shared/plan-check'
import {
  TriggerDescriptionFields,
  TriggerInputFields,
  TriggerNameField,
  TriggerScheduleFields,
  TriggerTargetFields
} from './automation-trigger-form-fields'
import { triggerWorkflowOption } from './automation-trigger-resource-options'
import type { ScheduleMachine, TriggerFormState } from './automation-trigger-types'
import type { AutomationOption, MissingMachines } from '@/shared/contracts/automation'
import type { AutomationTag } from '@rebroid/core/automation/definition'

export function AutomationTriggerFormDialog({
  machines,
  missing,
  automations,
  tagSuggestions,
  form,
  baseline,
  open,
  onOpenChangeComplete,
  saving,
  selectedMachine,
  onOpenChange,
  onSave,
  onUpdateForm,
  onUpdateWorkflow,
  onUpdateMachine,
  workflowFixed = false
}: {
  /** Opened from a workflow: hide the workflow picker and use one column. */
  workflowFixed?: boolean
  machines: readonly ScheduleMachine[]
  missing: MissingMachines
  automations: AutomationOption[]
  tagSuggestions: AutomationTag[]
  form: TriggerFormState | null
  baseline?: TriggerFormState | null
  open: boolean
  onOpenChangeComplete: (open: boolean) => void
  saving: boolean
  selectedMachine?: ScheduleMachine
  onOpenChange: (open: boolean) => void
  onSave: () => void
  onUpdateForm: (updater: (current: TriggerFormState) => TriggerFormState) => void
  onUpdateWorkflow: (automationId: string) => void
  onUpdateMachine: (machineKey: string) => void
}) {
  const t = useTranslations('automationTriggers.form')
  const tOptions = useTranslations('automationTriggers.options')
  const selectedWorkflow = automations.find(automation => automation.id === form?.automationId)
  const runnable = Boolean(
    selectedMachine && selectedWorkflow && canRunOnMachine(selectedMachine, workflowMachineType(selectedWorkflow))
  )
  // A saved schedule keeps its machine: it can be renamed or paused while that machine cannot run the workflow.
  const isStored =
    Boolean(form?.id) &&
    form?.automationId === baseline?.automationId &&
    fieldValuesEqual(form?.target, baseline?.target)
  const withoutMachine = selectedWorkflow !== undefined && workflowMachineType(selectedWorkflow) === null
  const validTarget = Boolean(selectedWorkflow) && (withoutMachine || runnable || isStored)
  const type = selectedWorkflow && workflowMachineType(selectedWorkflow)
  // The server lets somebody rename a schedule whose workflow is now for other machines, whatever its steps are.
  const isForOthers =
    isStored && type !== undefined && (form?.target?.kind ?? null) !== (type && machineTypeTargets[type])
  const problems = usePlanProblems(open && !isForOthers ? selectedWorkflow?.id : undefined, 'schedule')
  // A saved schedule that can no longer run can still be paused.
  const isRefused = problems.length > 0 && (!form?.id || form.enabled)
  const planProblems = (
    <PlanProblems
      problems={problems}
      trigger='schedule'
    />
  )
  const fieldProps = { saving, onUpdateForm }
  const targetProps = {
    ...fieldProps,
    baseline,
    machines,
    missing,
    selectedMachine,
    selectedWorkflow,
    onUpdateMachine
  }
  const inputProps = { selectedWorkflow, onUpdateForm }
  const dataLoss = (
    <WorkflowDataLossList
      unattended
      losesData={selectedWorkflow?.losesData}
    />
  )
  const descriptionProps = { ...fieldProps, tagSuggestions }
  return (
    <FieldChangesProvider
      value={form}
      baseline={baseline}
    >
      <ResponsiveDialog
        open={open}
        onOpenChangeComplete={onOpenChangeComplete}
        onOpenChange={nextOpen => {
          if (!saving) onOpenChange(nextOpen)
        }}
      >
        <ResponsiveDialogContent
          data-editor-dialog=''
          dialogClassName={
            workflowFixed
              ? 'flex max-h-[85dvh] max-w-full flex-col overflow-hidden sm:max-w-xl'
              : 'flex max-w-full flex-col overflow-hidden sm:max-w-2xl lg:max-w-5xl xl:min-h-[min(42rem,85dvh)] xl:max-w-[96rem]'
          }
          drawerClassName='max-h-[92dvh]'
          showCloseButton={!saving}
        >
          <DialogHeader className='shrink-0 max-lg:px-5 lg:pr-6'>
            <ResponsiveDialogTitle>{form?.id ? t('editTitle') : t('newTitle')}</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>
              {workflowFixed && selectedWorkflow
                ? t('descriptionForWorkflow', { workflow: selectedWorkflow.name })
                : t('description')}
            </ResponsiveDialogDescription>
          </DialogHeader>
          {form ? (
            <form
              className='flex min-h-0 min-w-0 grow flex-col gap-4 max-lg:px-5 max-lg:pt-4 max-lg:pb-5'
              onSubmit={event => {
                event.preventDefault()
                if (!saving) onSave()
              }}
            >
              {form.changedByAssistant ? <AssistantHint of='schedule' /> : null}
              <div className='scrollbar-thin -mx-3 min-h-0 grow overflow-y-auto transform-gpu px-3 py-1'>
                {workflowFixed ? (
                  <fieldset
                    disabled={saving}
                    className='grid min-w-0 gap-6'
                  >
                    {planProblems}
                    <div className='grid min-w-0 gap-4'>
                      <TriggerScheduleFields
                        form={form}
                        {...fieldProps}
                      />
                    </div>
                    {withoutMachine ? null : (
                      <div className='grid min-w-0 gap-4'>
                        <TriggerTargetFields
                          form={form}
                          {...targetProps}
                        />
                      </div>
                    )}
                    <div className='grid min-w-0 gap-4 empty:hidden'>
                      <TriggerInputFields
                        form={form}
                        {...inputProps}
                      />
                    </div>
                    {dataLoss}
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
                        {t('descriptionAndTags')}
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
                      <legend className='mb-4 text-sm font-medium'>{t('detailsLegend')}</legend>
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
                      <legend className='mb-4 text-sm font-medium'>{t('workflowLegend')}</legend>
                      <FormField
                        label={t('workflowLabel')}
                        field='automationId'
                        className='wrap-anywhere'
                        description={
                          selectedWorkflow
                            ? triggerWorkflowOption(tOptions)(selectedWorkflow).description
                            : t('workflowHint')
                        }
                        error={form.automationId && !selectedWorkflow ? t('workflowMissing') : undefined}
                        layout='vertical'
                        required
                      >
                        <SingleSelectCombobox
                          options={automations.map(triggerWorkflowOption(tOptions))}
                          value={form.automationId}
                          disabled={saving}
                          placeholder={t('searchWorkflows')}
                          onValueChange={onUpdateWorkflow}
                        />
                      </FormField>
                      {planProblems}
                      {withoutMachine ? null : (
                        <TriggerTargetFields
                          form={form}
                          {...targetProps}
                        />
                      )}
                      {dataLoss}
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
              {selectedWorkflow && form.enabled && !isRefused && (withoutMachine || (runnable && selectedMachine)) ? (
                <p className='text-sm text-foreground-muted'>
                  {selectedMachine && !withoutMachine
                    ? t('summary', { workflow: selectedWorkflow.name, target: selectedMachine.name })
                    : t('summaryWithoutMachine', { workflow: selectedWorkflow.name })}
                </p>
              ) : null}
              <DialogActions
                className='shrink-0'
                onCancel={() => onOpenChange(false)}
                submitLabel={
                  <>
                    {form.id ? <IconDeviceFloppy className='size-4' /> : <IconPlus className='size-4' />}
                    {form.id ? t('saveChanges') : t('create')}
                  </>
                }
                pending={saving}
                pendingLabel={form.id ? t('saving') : t('creating')}
                disabled={
                  form.name.trim().length < 2 ||
                  !validTarget ||
                  isRefused ||
                  !hasPickedObjects(selectedWorkflow?.resourceInputs, form.inputs ?? {})
                }
              />
            </form>
          ) : null}
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </FieldChangesProvider>
  )
}
