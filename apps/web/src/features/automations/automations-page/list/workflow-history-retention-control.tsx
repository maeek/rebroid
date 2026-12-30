'use client'

import { useRef, useState } from 'react'
import { IconDots, IconHistory } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { FormField } from '@/components/ui/form-field'
import { Notice } from '@/components/ui/notice'
import { NumberInput } from '@/components/ui/number-input'
import { useAction } from '@/hooks/use-action'
import { toast } from '@/hooks/use-toast'
import { useFormatters } from '@/lib/use-formatters'
import { saveWorkflowHistoryRetentionAction } from '@/server/orchestrator/scheduled-tasks/actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { defaultWorkflowHistoryRetentionDays } from '@/shared/contracts/scheduled-task'
import { pagePath } from '@/shared/navigation/path'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { ActionResult } from '@/shared/actions/action-result'
import type { WorkflowHistoryRetention } from '@/shared/contracts/scheduled-task'

const RetentionForm = ({ saved, close }: { saved: WorkflowHistoryRetention; close: () => void }) => {
  const t = useTranslations('automationWorkflows.retention')
  const format = useFormatters()
  const [days, setDays] = useState(String(saved.retentionDays))
  const { run, pending, failure } = useAction()

  const save = () =>
    run(
      async () => {
        unwrapActionResult(await saveWorkflowHistoryRetentionAction(Number(days)))
        close()
        toast({ title: t('updated'), variant: 'success' })
      },
      { fallback: t('saveFailed') }
    )

  return (
    <DialogForm
      browserValidation
      submitLabel={t('save')}
      pendingLabel={t('saving')}
      pending={pending}
      failure={failure}
      onSubmit={() => void save()}
    >
      <FormField
        modified={Number(days) !== saved.retentionDays}
        label={t('daysLabel')}
        description={t('daysDescription', {
          min: format.number(1),
          max: format.number(3650),
          count: defaultWorkflowHistoryRetentionDays
        })}
        layout='vertical'
        hint={
          saved.enabled
            ? undefined
            : t.rich('paused', {
                link: chunks => <ResourceLink href={pagePath('/admin/system/maintenance-tasks')}>{chunks}</ResourceLink>
              })
        }
      >
        <NumberInput
          unit={t('daysUnit')}
          required
          min={1}
          max={3650}
          step={1}
          value={days}
          onChange={event => setDays(event.target.value)}
        />
      </FormField>
    </DialogForm>
  )
}

export const WorkflowHistoryRetentionControl = ({ initial }: { initial?: ActionResult<WorkflowHistoryRetention> }) => {
  const t = useTranslations('automationWorkflows.retention')
  const menuButton = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)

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
          <DropdownMenuItem onSelect={() => setOpen(true)}>
            <IconHistory aria-hidden />
            {t('menuItem')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        size='md'
        title={t('title')}
        description={t('description')}
        finalFocus={menuButton}
      >
        {initial?.ok ? (
          <RetentionForm
            saved={initial.data}
            close={() => setOpen(false)}
          />
        ) : (
          initial && (
            <Notice
              tone='danger'
              description={initial.error.message}
              requestId={initial.requestId}
            />
          )
        )}
      </FormDialog>
    </>
  )
}
