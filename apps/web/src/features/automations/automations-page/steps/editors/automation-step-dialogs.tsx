'use client'

import { useState } from 'react'
import { IconCheck } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { useValueChange } from '@/hooks/use-value-change'
import type { AutomationStepForm } from '../../editor/builder-utils'

export function AutomationStepSettingsDialog({
  open,
  step,
  takenIds,
  onOpenChange,
  onApply
}: {
  open: boolean
  step: AutomationStepForm | null
  takenIds: ReadonlySet<string>
  onOpenChange: (open: boolean) => void
  onApply: (stepId: string) => void
}) {
  const [stepId, setStepId] = useState(() => (open ? (step?.id ?? '') : ''))
  const nextId = stepId.trim()
  const error = stepIdError(nextId, step?.id.trim() ?? '', takenIds)

  useValueChange([open, step?.id], () => {
    if (open) setStepId(step?.id ?? '')
  })

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
    >
      <DialogContent data-editor-dialog=''>
        <DialogHeader>
          <DialogTitle>Step settings</DialogTitle>
          <DialogDescription className='sr-only'>Edit selected step settings.</DialogDescription>
        </DialogHeader>
        <FormField
          controlId='automation-selected-step-id'
          label='Step ID'
          description='Used when referencing this step from other steps.'
          layout='vertical'
          error={error}
        >
          <Input
            id='automation-selected-step-id'
            value={stepId}
            placeholder='Generated when empty'
            onChange={event => setStepId(event.target.value)}
          />
        </FormField>
        <DialogFooter>
          <Button
            variant='secondary'
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            disabled={Boolean(error)}
            onClick={() => {
              onApply(nextId)
              onOpenChange(false)
            }}
          >
            <IconCheck className='size-4' />
            Apply
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// Steps refer to each other by ID, so a rename must not reuse another step's ID or clear a set one.
// The orchestrator rejects longer step IDs on save.
const maxStepIdLength = 120

const stepIdError = (nextId: string, currentId: string, takenIds: ReadonlySet<string>) => {
  if (!nextId) return currentId ? 'Enter a step ID. Other steps may refer to this one.' : undefined
  if (nextId.length > maxStepIdLength) return `Use ${maxStepIdLength} characters or fewer.`
  if (nextId !== currentId && takenIds.has(nextId)) return 'Another step already uses this ID.'
  return undefined
}
