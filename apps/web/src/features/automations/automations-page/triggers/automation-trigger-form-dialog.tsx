'use client'

import { IconDeviceFloppy, IconPlus } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { Disclosure, DisclosureChevron, DisclosureSummary } from '@/components/ui/disclosure'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { FormField } from '@/components/ui/form-field'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { isAndroidWorkflow } from '@/shared/model/workflows/workflow-machine'
import { DevicesOnlyNotice } from '@/shared/ui/automation/devices-only-notice'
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
  const t = useTranslations('automationTriggers.form')
  const tOptions = useTranslations('automationTriggers.options')
  const selectedWorkflow = automations.find(automation => automation.id === form?.automationId)
  // One that is already stored can still be renamed or turned off after its workflow changed its type.
  const storedTarget =
    Boolean(form?.id) &&
    form?.automationId === baseline?.automationId &&
    form?.targetDeviceId === baseline?.targetDeviceId
  const validTarget = Boolean(
    selectedApplication && selectedWorkflow && (storedTarget || isAndroidWorkflow(selectedWorkflow))
  )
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
            <DialogTitle>{form?.id ? t('editTitle') : t('newTitle')}</DialogTitle>
            <DialogDescription>
              {workflowFixed && selectedWorkflow
                ? t('descriptionForWorkflow', { workflow: selectedWorkflow.name })
                : t('description')}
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
                      <legend className='mb-4 text-sm font-medium'>{t('deviceLegend')}</legend>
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
              <DevicesOnlyNotice workflow={selectedWorkflow} />
              {selectedWorkflow && validTarget && selectedApplication && form.enabled && (
                <p className='text-sm text-foreground-muted'>
                  {t('summary', { workflow: selectedWorkflow.name, target: selectedApplication.name })}
                </p>
              )}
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
                disabled={form.name.trim().length < 2 || !validTarget}
              />
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
    </FieldChangesProvider>
  )
}
