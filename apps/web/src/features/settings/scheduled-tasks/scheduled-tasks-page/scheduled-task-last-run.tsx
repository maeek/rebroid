'use client'

import { IconCircleCheck, IconAlertCircle, IconChevronRight, IconLoader2 } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from '@/components/ui/dialog'
import { Notice } from '@/components/ui/notice'
import { useFormatters } from '@/lib/use-formatters'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { DetailFields } from '@/shared/ui/detail-fields'
import { useScheduledTasksControllerContext } from './scheduled-tasks-context'
import type { ScheduledTask } from '@/shared/contracts/scheduled-task'

export const ScheduledTaskLastRun = ({ task }: { task: ScheduledTask }) => {
  const t = useTranslations('settingsScheduledTasks.lastRun')
  const tUi = useTranslations('ui')
  const format = useFormatters()
  const { runningTaskId } = useScheduledTasksControllerContext()
  if (runningTaskId === task.id) {
    return (
      <span
        role='status'
        aria-label={t('runningTask', { name: task.name })}
        className='flex items-center gap-1 text-foreground-muted'
      >
        <IconLoader2
          aria-hidden
          className='size-4 motion-safe:animate-spin'
        />
        {t('running')}
      </span>
    )
  }
  if (task.lastStatus === 'never_run') return <span className='text-foreground-muted'>{t('neverRun')}</span>
  return (
    <div className='grid justify-items-start gap-1'>
      {task.lastStatus === 'failed' ? (
        <Dialog>
          <DialogTrigger asChild>
            <Button
              type='button'
              variant='link'
              className='h-auto gap-1 p-0 text-danger has-[>svg]:px-0'
              aria-label={t('viewFailed', { name: task.name })}
            >
              <IconAlertCircle
                aria-hidden='true'
                className='size-4'
              />
              {t('failed')}
              <IconChevronRight
                aria-hidden='true'
                className='size-3'
              />
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t('failedTitle')}</DialogTitle>
              <DialogDescription>{task.name}</DialogDescription>
            </DialogHeader>
            <DetailFields fields={[{ label: t('runTime'), value: format.dateTime(task.lastRunAt, '-') }]} />
            <Notice
              tone='danger'
              title={t('failureDetails')}
              description={task.lastError ?? t('noErrorDetails')}
              live='off'
            />
            <DialogFooter>
              <DialogClose asChild>
                <Button variant='secondary'>{tUi('dialog.close')}</Button>
              </DialogClose>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : (
        <span className='flex items-center gap-1 text-success'>
          <IconCircleCheck
            aria-hidden='true'
            className='size-4'
          />
          {t('success')}
        </span>
      )}
      <DateTimeValue
        value={task.lastRunAt}
        compact
      />
    </div>
  )
}
