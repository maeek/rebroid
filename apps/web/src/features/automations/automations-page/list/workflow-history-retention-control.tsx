'use client'

import { useRef, useState, useTransition } from 'react'
import { IconDots, IconHistory } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DialogHeader } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { FormField } from '@/components/ui/form-field'
import { Notice } from '@/components/ui/notice'
import { NumberInput } from '@/components/ui/number-input'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'
import { toast } from '@/hooks/use-toast'
import { useFormatters } from '@/lib/use-formatters'
import { saveWorkflowHistoryRetentionAction } from '@/server/orchestrator/scheduled-tasks/actions'
import { defaultWorkflowHistoryRetentionDays } from '@/shared/contracts/scheduled-task'
import type { ActionResult } from '@/shared/actions/action-result'
import type { WorkflowHistoryRetention } from '@/shared/contracts/scheduled-task'

export const WorkflowHistoryRetentionControl = ({ initial }: { initial?: ActionResult<WorkflowHistoryRetention> }) => {
  const t = useTranslations('automationWorkflows.retention')
  const format = useFormatters()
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
        toast({ title: t('updated'), variant: 'success' })
      } catch {
        setSaveError({ message: t('saveFailed') })
      }
    })
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            ref={menuButton}
            variant='ghost'
            size='icon-header'
            aria-label={t('menu')}
            title={t('menu')}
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
            {t('menuItem')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ResponsiveDialog
        open={open}
        onOpenChange={next => {
          if (!saving) setOpen(next)
        }}
      >
        <ResponsiveDialogContent
          finalFocus={menuButton}
          dialogClassName='sm:max-w-md'
          showCloseButton={!saving}
        >
          <ResponsiveDialogBody>
            <DialogHeader>
              <ResponsiveDialogTitle>{t('title')}</ResponsiveDialogTitle>
              <ResponsiveDialogDescription>{t('description')}</ResponsiveDialogDescription>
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
                  label={t('daysLabel')}
                  description={t('daysDescription', {
                    min: format.number(1),
                    max: format.number(3650),
                    count: defaultWorkflowHistoryRetentionDays
                  })}
                  layout='vertical'
                >
                  <NumberInput
                    unit={t('daysUnit')}
                    required
                    min={1}
                    max={3650}
                    step={1}
                    disabled={saving}
                    value={days}
                    onChange={event => setDays(event.target.value)}
                  />
                </FormField>
                {initial.data.enabled ? null : <Notice>{t('paused')}</Notice>}
                {saveError ? (
                  <Notice
                    tone='danger'
                    description={saveError.message}
                    requestId={saveError.requestId}
                  />
                ) : null}
                <DialogActions
                  pending={saving}
                  pendingLabel={t('saving')}
                  submitLabel={t('save')}
                />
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
          </ResponsiveDialogBody>
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </>
  )
}
