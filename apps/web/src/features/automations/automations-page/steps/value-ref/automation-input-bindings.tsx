'use client'

import { createContext, useContext, type ReactNode } from 'react'
import { actionInputBindingType } from '@rebroid/core/automation/command-registry'
import type { AutomationStepReferenceOption } from './automation-value-ref-constants'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type { WorkflowValueInput } from '@rebroid/core/automation/definition'

export const WorkflowInputDeclarationsContext = createContext<WorkflowValueInput[]>([])

export const WorkflowVariableCreationContext = createContext<
  | ((options: {
      allowSecret: boolean
      onCreated: (key: string) => void
      onClose: () => void
      returnFocus: () => HTMLElement | null
    }) => ReactNode)
  | null
>(null)

export const AutomationInputContext = createContext<{
  command?: AutomationCommand
  input: Record<string, unknown>
  stepOptions: AutomationStepReferenceOption[]
  patchInput: (patch: Record<string, unknown>) => void
} | null>(null)

/** The schema of a field of the step in the editor, and the type of the values that it takes from the workflow. */
export function useAutomationField(field?: string) {
  const context = useContext(AutomationInputContext)
  const command = context?.command
  const properties = command?.inputSchema.properties
  const rawProperty: unknown =
    field && properties && typeof properties === 'object' ? Reflect.get(properties, field) : undefined
  const property = rawProperty && typeof rawProperty === 'object' ? (rawProperty as Record<string, unknown>) : undefined
  const type = field && command ? actionInputBindingType(command.uses, field, property) : undefined
  return { context, property, type }
}
