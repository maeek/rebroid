'use client'

import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { ResourcePicker } from '@/shared/ui/resource-picker/resource-picker'
import { useAskAtRun } from '../../steps/shared/ask-at-run-context'
import { machineFieldOf } from './twins'
import { thisMachine, useWorkflowObjects } from './workflow-objects'
import type { AutomationStepReferenceOption } from '../../steps/value-ref/automation-value-ref-constants'
import type { WorkflowCommand } from '@/shared/contracts/workflow-steps'
import type { ManagedKind } from '@rebroid/core/automation/management/action'

/** The machine of a step that runs on the workflow's own one. Another machine makes it the step that names it. */
export function TwinMachineField({
  twin,
  stepOptions,
  onChange
}: {
  twin: WorkflowCommand
  stepOptions: readonly AutomationStepReferenceOption[]
  onChange: (machine: unknown) => void
}) {
  const field = machineFieldOf(twin)
  return field ? (
    <MachineField
      kind={field.kind}
      twin={twin}
      stepOptions={stepOptions}
      onChange={onChange}
    />
  ) : null
}

function MachineField({
  kind,
  twin,
  stepOptions,
  onChange
}: {
  kind: ManagedKind
  twin: WorkflowCommand
  stepOptions: readonly AutomationStepReferenceOption[]
  onChange: (machine: unknown) => void
}) {
  const t = useTranslations('managementSteps')
  const losesData = twin.losesData === true
  const { single } = useWorkflowObjects(kind, stepOptions, losesData)
  const { ask } = useAskAtRun(kind)
  const label = t('form.machine')
  return (
    <FormField
      layout='vertical'
      label={label}
    >
      <ResourcePicker
        kind={kind}
        uses={twin.uses}
        value={thisMachine}
        fromWorkflow={single}
        askAtRun={() => ask(label, key => onChange({ $input: key }))}
        askAtRunRefused={losesData ? t('resource.askRefused') : undefined}
        onChange={onChange}
      />
    </FormField>
  )
}
