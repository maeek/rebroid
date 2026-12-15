import { maxWorkflowInputValueLength } from '@rebroid/core/automation/workflow-inputs'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import type { WorkflowInputDeclaration } from '@rebroid/core/automation/definition'

export function WorkflowRunInputs({
  inputs = [],
  configuredSecrets = [],
  values,
  onChange
}: {
  inputs?: WorkflowInputDeclaration[]
  configuredSecrets?: string[]
  values: Record<string, string>
  onChange: (values: Record<string, string>) => void
}) {
  const t = useTranslations('sharedUi.runInputs')
  return inputs.map(input => (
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
}
