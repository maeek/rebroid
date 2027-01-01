import { managedRefSchemaOf } from '@rebroid/core/automation/management/ref'
import { FormField } from '@/components/ui/form-field'
import { ResourcePicker } from '@/shared/ui/resource-picker/resource-picker'
import type { WorkflowResourceInput } from '@rebroid/core/automation/definition'
import type { ManagedRef } from '@rebroid/core/automation/management/action'

export type PickedInput = Omit<WorkflowResourceInput, 'type'>

/** The object that the value of an input names. Its label stays with it, to show the object after it is gone. */
const pickedObject = ({ kind }: PickedInput, value: string | undefined): ManagedRef | undefined => {
  if (!value) return undefined
  try {
    return managedRefSchemaOf(kind).safeParse(JSON.parse(value)).data
  } catch {
    return undefined
  }
}

/** Whether every object that the workflow needs is picked. */
export const hasPickedObjects = (
  inputs: readonly PickedInput[] | undefined,
  values: Readonly<Record<string, string>>
) => inputs?.every(input => !input.required || pickedObject(input, values[input.key])) ?? true

/** An input for which a person picks an object. Its value travels as text, as those of the other inputs do. */
export const ResourceInputField = ({
  input,
  value,
  onChange,
  disabled,
  modified,
  error
}: {
  input: PickedInput
  value: string | undefined
  onChange: (value: string) => void
  disabled?: boolean
  modified?: boolean
  error?: string
}) => (
  <FormField
    label={input.key}
    layout='vertical'
    required={input.required}
    modified={modified}
    error={error}
  >
    <ResourcePicker
      kind={input.kind}
      value={pickedObject(input, value)}
      fromWorkflow={[]}
      disabled={disabled}
      onChange={picked => onChange(JSON.stringify(picked))}
    />
  </FormField>
)
