import { useCallback } from 'react'
import { useManagementText } from '../../actions/management/management-text'
import type { WorkflowCommand } from '@/shared/contracts/workflow-steps'
import type { ManagementField } from '@rebroid/core/automation/management/action'

const fieldAt = (fields: Readonly<Record<string, ManagementField>> | undefined, [key, ...rest]: string[]) => {
  const field = fields?.[key]
  if (rest.length === 0 || field?.type !== 'object') return field
  return fieldAt(field.fields, rest)
}

/** The name of a field of a management step, given with its path, such as `recipe.memoryMb`. */
export const useManagementFieldLabel = () => {
  const text = useManagementText()
  return useCallback(
    (command: WorkflowCommand, path: string) => {
      const keys = path.split('.')
      return text.field(command.uses, keys, fieldAt(command.management?.fields, keys)) ?? path
    },
    [text]
  )
}
