'use client'

import { useRef, useState, useTransition } from 'react'
import { IconDots, IconHistory } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { FormField } from '@/components/ui/form-field'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { NumericUnitInput } from '@/components/ui/numeric-unit-input'
import { toast } from '@/hooks/use-toast'
import { saveWorkflowHistoryRetentionAction } from '@/server/orchestrator/scheduled-tasks/actions'
import { defaultWorkflowHistoryRetentionDays } from '@/shared/contracts/scheduled-task'
import type { ActionResult } from '@/shared/actions/action-result'
import type { WorkflowHistoryRetention } from '@/shared/contracts/scheduled-task'

export const WorkflowHistoryRetentionControl = ({ initial }: { initial?: ActionResult<WorkflowHistoryRetention> }) => {
  const menuButton = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [days, setDays] = useState('')
  const [saveError, setSaveError] = useState<{ message: string; requestId?: string }>()
  const [saving, startSaving] = useTransition()

  const save = () => {
    if (!initial?.ok || saving) return
    setSaveError(undefined)
    startSaving(async () => {
      try {
        const result = await saveWorkflowHistoryRetentionAction(Number(days))
        if (!result.ok) {
          setSaveError(result.error)
          return
        }
        setOpen(false)
        toast({ title: 'Workflow history retention updated', variant: 'success' })
      } catch {
        setSaveError({ message: 'Could not save workflow history retention. Try again.' })
      }
    })
  }

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (!saving) setOpen(next)
      }}
    >
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            ref={menuButton}
            variant='ghost'
            size='icon-header'
            aria-label='Workflow options'
            title='Workflow options'
            disabled={!initial}
          >
            <IconDots aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align='end'>
          <DropdownMenuItem
            onSelect={() => {
              if (initial?.ok) setDays(String(initial.data.retentionDays))
              setSaveError(undefined)
              setOpen(true)
            }}
          >
            <IconHistory aria-hidden />
            Run history retention
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <DialogContent
        finalFocus={menuButton}
        className='sm:max-w-md'
        showCloseButton={!saving}
      >
        <DialogHeader>
          <DialogTitle>Workflow run history retention</DialogTitle>
          <DialogDescription>
            The built-in maintenance task removes older completed workflow runs across the platform on its schedule.
          </DialogDescription>
        </DialogHeader>
        {initial?.ok ? (
          <form
            className='grid gap-6'
            onSubmit={event => {
              event.preventDefault()
              save()
            }}
          >
            <FormField
              modified={Number(days) !== initial.data.retentionDays}
              label='Retention days'
              description={`Keep runs for 1–3,650 days. The default is ${defaultWorkflowHistoryRetentionDays} days.`}
              layout='vertical'
            >
              <NumericUnitInput
                unit='days'
                type='number'
                required
                min={1}
                max={3650}
                step={1}
                disabled={saving}
                value={days}
                onChange={event => setDays(event.target.value)}
              />
            </FormField>
            {initial.data.enabled ? null : <Notice>Automatic cleanup is paused in Maintenance tasks.</Notice>}
            {saveError ? (
              <Notice
                tone='danger'
                description={saveError.message}
                requestId={saveError.requestId}
              />
            ) : null}
            <DialogFooter>
              <DialogClose asChild>
                <Button
                  type='button'
                  variant='secondary'
                  disabled={saving}
                >
                  Cancel
                </Button>
              </DialogClose>
              <MutationButton
                type='submit'
                pending={saving}
                animate
                pendingLabel='Saving…'
              >
                Save retention
              </MutationButton>
            </DialogFooter>
          </form>
        ) : (
          initial && (
            <Notice
              tone='danger'
              description={initial.error.message}
              requestId={initial.requestId}
            />
          )
        )}
      </DialogContent>
    </Dialog>
  )
}
