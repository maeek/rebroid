import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { cronToSchedule } from '@/shared/model/automation-schedule'
import { useCellHint } from '../data-grid/data-grid-cell-hint'

type ScheduleTranslator = ReturnType<typeof useTranslations<'sharedUi.schedule'>>

const scheduleParts = (expression: string, t: ScheduleTranslator) => {
  const schedule = cronToSchedule(expression)
  if (schedule.frequency === 'custom') {
    return { frequency: expression, time: t('cronExpression') }
  }
  if (schedule.frequency === 'hourly') {
    return { frequency: t('summary.hourly', { hours: schedule.intervalHours }), time: null }
  }
  if (schedule.frequency === 'weekly') {
    return { frequency: t('summary.weekly', { day: schedule.weekday }), time: schedule.time }
  }
  if (schedule.frequency === 'monthly') {
    return { frequency: t('summary.monthly', { day: schedule.monthDay }), time: schedule.time }
  }
  return { frequency: t('summary.daily'), time: schedule.time }
}

export const ScheduleValue = ({ expression, className }: { expression: string; className?: string }) => {
  const t = useTranslations('sharedUi.schedule')
  const hint = useCellHint()
  const { frequency, time } = scheduleParts(expression, t)
  return (
    <div
      className={cn('grid gap-1', className)}
      {...hint(expression)}
    >
      <span className='truncate'>{frequency}</span>
      {time ? <span className='text-xs tabular-nums text-foreground-muted'>{time}</span> : null}
    </div>
  )
}
