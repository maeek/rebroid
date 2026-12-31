'use client'

import { useId, useState } from 'react'
import { IconCalendarRepeat } from '@tabler/icons-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { MutationSwitch } from '@/components/ui/mutation-switch'
import { Notice } from '@/components/ui/notice'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useFailureText } from '@/hooks/use-failure-text'
import { useImmediateSave } from '@/hooks/use-immediate-save'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import { useFormatters } from '@/lib/use-formatters'
import { updateScheduledTaskAction } from '@/server/orchestrator/scheduled-tasks/actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { pagePath } from '@/shared/navigation/path'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { ScheduledTask } from '@/shared/contracts/scheduled-task'

const schedules = {
  hourly: '0 * * * *',
  sixHours: '0 */6 * * *',
  twelveHours: '0 */12 * * *',
  daily: '0 3 * * *'
} as const

type Schedule = keyof typeof schedules

const scheduleKeys = Object.keys(schedules) as Schedule[]
/** A schedule that somebody wrote on the page of maintenance tasks. */
const custom = 'custom'

const queryKey = ['automatic-image-update-check'] as const

const AutomaticCheckForm = ({ task }: { task: ScheduledTask }) => {
  const t = useTranslations('platform.images.updates.automatic')
  const formatters = useFormatters()
  const failureText = useFailureText()
  const queryClient = useQueryClient()
  const { pendingId, savedId, save } = useImmediateSave()
  const id = useId()
  const schedule = scheduleKeys.find(key => schedules[key] === task.cronExpression) ?? custom

  const change = async (field: 'enabled' | 'schedule', input: { enabled: boolean } | { cronExpression: string }) => {
    try {
      await save(field, async () => {
        queryClient.setQueryData(queryKey, unwrapActionResult(await updateScheduledTaskAction({ id: task.id, input })))
      })
    } catch (error) {
      toast({ title: t('saveFailed'), ...failureText.toastFields(error), variant: 'danger' })
    }
  }

  return (
    <div className='grid gap-4'>
      <div className='flex items-start justify-between gap-4'>
        <div className='grid gap-1'>
          <label
            htmlFor={`${id}-enabled`}
            className='text-sm font-medium'
          >
            {t('label')}
          </label>
          <p
            id={`${id}-description`}
            className='text-xs text-pretty text-foreground-muted'
          >
            {t('description')}
          </p>
        </div>
        <MutationSwitch
          id={`${id}-enabled`}
          aria-describedby={`${id}-description`}
          feedback='before'
          checked={task.enabled}
          pending={pendingId === 'enabled'}
          success={savedId === 'enabled'}
          disabled={pendingId !== null}
          onCheckedChange={enabled => void change('enabled', { enabled })}
        />
      </div>
      <div className='grid gap-1.5'>
        <label
          htmlFor={`${id}-schedule`}
          className='text-sm font-medium'
        >
          {t('schedule')}
        </label>
        <Select
          value={schedule}
          disabled={!task.enabled || pendingId !== null}
          onValueChange={value => {
            const next = scheduleKeys.find(key => key === value)
            if (next) void change('schedule', { cronExpression: schedules[next] })
          }}
        >
          <SelectTrigger
            id={`${id}-schedule`}
            className='w-full'
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {scheduleKeys.map(key => (
              <SelectItem
                key={key}
                value={key}
              >
                {t(`schedules.${key}`)}
              </SelectItem>
            ))}
            {schedule === custom && (
              <SelectItem value={custom}>{t('schedules.custom', { schedule: task.cronExpression })}</SelectItem>
            )}
          </SelectContent>
        </Select>
        {task.enabled && task.nextRunAt && (
          <p className='text-xs text-foreground-muted'>{t('next', { time: formatters.dateTime(task.nextRunAt) })}</p>
        )}
      </div>
      <ResourceLink
        href={pagePath('/admin/system/maintenance-tasks')}
        className='justify-self-start text-sm'
      >
        {t('allTasks')}
      </ResourceLink>
    </div>
  )
}

const AutomaticCheckContent = () => {
  const t = useTranslations('platform.images.updates.automatic')
  const { data: task, isError } = useQuery({
    queryKey,
    queryFn: ({ signal }) => getBff<ScheduledTask>('/api/bff/platform/image-updates/automatic', signal)
  })
  if (task) return <AutomaticCheckForm task={task} />
  if (isError) return <Notice tone='danger'>{t('loadFailed')}</Notice>
  return (
    <div
      aria-busy
      className='grid gap-4'
    >
      <Skeleton className='h-12' />
      <Skeleton className='h-16' />
      <Skeleton className='h-5 w-40' />
    </div>
  )
}

/** Whether and how often Rebroid looks for newer images by itself. */
export const AutomaticCheckSettings = () => {
  const t = useTranslations('platform.images.updates.automatic')
  const [open, setOpen] = useState(false)
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              type='button'
              variant='ghost'
              size='icon-md'
              aria-label={t('open')}
            >
              <IconCalendarRepeat aria-hidden />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>{t('open')}</TooltipContent>
      </Tooltip>
      <PopoverContent
        align='end'
        aria-label={t('open')}
        className='w-80'
      >
        <AutomaticCheckContent />
      </PopoverContent>
    </Popover>
  )
}
