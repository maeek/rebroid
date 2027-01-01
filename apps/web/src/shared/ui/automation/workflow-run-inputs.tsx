import { maxWorkflowInputValueLength } from '@rebroid/core/automation/workflow-inputs'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { ResourceInputField, type PickedInput } from './resource-input-field'
import { WorkflowDataLossList } from './workflow-data-loss'
import type { RunnableAutomationOption } from '@/shared/contracts/automation'
import type { WorkflowValueInput } from '@rebroid/core/automation/definition'

export function WorkflowRunInputs({
  inputs = [],
  resourceInputs = [],
  configuredSecrets = [],
  values,
  onChange
}: {
  inputs?: WorkflowValueInput[]
  resourceInputs?: readonly PickedInput[]
  configuredSecrets?: string[]
  values: Record<string, string>
  onChange: (values: Record<string, string>) => void
}) {
  const t = useTranslations('sharedUi.runInputs')
  const objects = resourceInputs.map(input => (
    <ResourceInputField
      key={input.key}
      input={input}
      value={values[input.key]}
      onChange={value => onChange({ ...values, [input.key]: value })}
    />
  ))
  const texts = inputs.map(input => (
    <FormField
      key={input.key}
      label={input.key}
      layout='vertical'
      required={input.required && input.default === undefined && !configuredSecrets.includes(input.key)}
      description={configuredSecrets.includes(input.key) ? t('savedSecret') : undefined}
    >
      <Input
        value={values[input.key] ?? ''}
        type={input.type === 'secret' ? 'password' : 'text'}
        autoComplete={input.type === 'secret' ? 'new-password' : 'off'}
        maxLength={maxWorkflowInputValueLength}
        placeholder={input.default}
        onChange={event => {
          const next = { ...values }
          if (event.target.value === '') delete next[input.key]
          else next[input.key] = event.target.value
          onChange(next)
        }}
      />
    </FormField>
  ))
  return (
    <>
      {objects}
      {texts}
    </>
  )
}

/** What a run dialog asks for and says about the workflow that it starts: its inputs, and what it can delete. */
export const WorkflowRunFields = ({
  workflow,
  values,
  onChange
}: {
  workflow: RunnableAutomationOption | undefined
  values: Record<string, string>
  onChange: (values: Record<string, string>) => void
}) => (
  <>
    <WorkflowRunInputs
      inputs={workflow?.inputs}
      resourceInputs={workflow?.resourceInputs}
      configuredSecrets={workflow?.configuredSecrets}
      values={values}
      onChange={onChange}
    />
    <WorkflowDataLossList losesData={workflow?.losesData} />
  </>
)
