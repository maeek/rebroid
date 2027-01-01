'use client'

import { NoInputState } from '../shared/action-fields'
import { GeneratedFields } from './generated-fields'
import { useManagementText } from './management-text'
import type { AutomationActionEditorProps } from '../automation-action-definition'

/** The settings of a step that manages something in Rebroid, or runs another workflow. */
export function ManagementEditor({ command, input, replaceInput, focus }: AutomationActionEditorProps) {
  const text = useManagementText()
  // The account may lack the step, which the problems of the step say.
  if (!command) return <NoInputState />
  const about = text.about(command.uses)
  return (
    <div className='grid min-w-0 gap-5'>
      {about ? <p className='text-sm text-pretty text-foreground-muted'>{about}</p> : null}
      <GeneratedFields
        command={command}
        input={input}
        onChange={replaceInput}
        focusField={focus?.field}
        focusRequest={focus}
      />
    </div>
  )
}
