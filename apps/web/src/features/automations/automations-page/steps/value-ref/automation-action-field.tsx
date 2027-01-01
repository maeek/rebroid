'use client'

import type { ReactNode } from 'react'
import { acceptsWorkflowInput } from '@rebroid/core/automation/command-registry'
import { FormField } from '@/components/ui/form-field'
import { useAutomationField } from './automation-input-bindings'
import { BindableField } from './bindable-field'

type ActionFieldProps = {
  field?: string
  label: string
  description?: string
  error?: string
  /** For a text of several lines. */
  multiline?: boolean
  children: ReactNode
}

/** A field of a form made by hand. It takes values from the workflow where the field of its step does. */
export function AutomationActionField({ field, multiline, children, ...details }: ActionFieldProps) {
  const { context, property, type } = useAutomationField(field)
  const command = context?.command
  if (!field || !type || !context || !command) {
    return (
      <FormField
        layout='vertical'
        {...details}
      >
        {children}
      </FormField>
    )
  }
  const takesInputs = type === 'string' && acceptsWorkflowInput(command.uses, field, 'text')
  const takesSecrets = takesInputs && acceptsWorkflowInput(command.uses, field, 'secret')
  const isFreeText = takesInputs && !Array.isArray(property?.enum)
  const inputs = takesInputs ? ('text' as const) : ('none' as const)
  return (
    <div
      className='min-w-0'
      data-step-field={field}
    >
      <BindableField
        {...details}
        chips
        value={context.input[field]}
        type={type}
        accepts={takesSecrets ? 'text-and-secret' : inputs}
        takesText={isFreeText}
        multiline={multiline}
        stepOptions={context.stepOptions}
        fallback={command.editor.inputDefaults[field]}
        onChange={next => context.patchInput({ [field]: next })}
      >
        {children}
      </BindableField>
    </div>
  )
}
