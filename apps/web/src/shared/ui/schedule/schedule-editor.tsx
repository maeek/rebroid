'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Visible } from '@/components/ui/visible'
import { clampScheduleInteger, defaultSchedule, scheduleToCron, weekdays } from '@/shared/model/automation-schedule'
import { SchedulePreviewDescription } from './schedule-preview-description'
import type { ScheduleDraft } from '@/shared/model/automation-schedule'

export const ScheduleEditor = ({
  schedule,
  enabled = true,
  onScheduleChange
}: {
  schedule: ScheduleDraft
  enabled?: boolean
  onScheduleChange: (patch: Partial<ScheduleDraft>) => void
}) => {
  const t = useTranslations('sharedUi.schedule')
  const updateSchedule = (patch: Partial<ScheduleDraft>) => onScheduleChange({ ...patch, originalCron: undefined })

  if (schedule.frequency === 'custom') {
    return (
      <fieldset className='grid min-w-0 gap-4'>
        <legend className='mb-4 text-sm font-medium text-foreground'>{t('legend')}</legend>
        <FormField
          label={t('cronExpression')}
          field={['schedule', 'originalCron']}
          layout='vertical'
        >
          <Input
            readOnly
            value={schedule.originalCron ?? ''}
          />
        </FormField>
        <SchedulePreviewDescription
          expression={scheduleToCron(schedule)}
          enabled={enabled}
        />
        <div>
          <Button
            type='button'
            variant='outline'
            onClick={() => updateSchedule(defaultSchedule)}
          >
            {t('replace')}
          </Button>
        </div>
      </fieldset>
    )
  }

  return (
    <fieldset className='grid min-w-0 gap-4'>
      <legend className='mb-4 text-sm font-medium text-foreground'>{t('legend')}</legend>
      <div className='grid min-w-0 gap-x-form-column gap-y-4 sm:grid-cols-2'>
        <FormField
          label={t('frequency')}
          field={['schedule', 'frequency']}
          layout='vertical'
        >
          <Select
            value={schedule.frequency}
            onValueChange={value => updateSchedule({ frequency: value })}
          >
            <SelectTrigger className='w-full'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value='hourly'>{t('frequencyOption.hourly')}</SelectItem>
              <SelectItem value='daily'>{t('frequencyOption.daily')}</SelectItem>
              <SelectItem value='weekly'>{t('frequencyOption.weekly')}</SelectItem>
              <SelectItem value='monthly'>{t('frequencyOption.monthly')}</SelectItem>
            </SelectContent>
          </Select>
        </FormField>
        <Visible when={schedule.frequency === 'hourly'}>
          <FormField
            label={t('intervalHours')}
            field={['schedule', 'intervalHours']}
            layout='vertical'
          >
            <Input
              type='number'
              className='max-w-48'
              min={1}
              max={24}
              value={schedule.intervalHours}
              onChange={event =>
                updateSchedule({ intervalHours: clampScheduleInteger(Number(event.target.value), 1, 24) })
              }
            />
          </FormField>
        </Visible>
        <Visible when={schedule.frequency !== 'hourly'}>
          <FormField
            label={t('time')}
            field={['schedule', 'time']}
            layout='vertical'
          >
            <Input
              type='time'
              value={schedule.time}
              onChange={event => updateSchedule({ time: event.target.value || defaultSchedule.time })}
            />
          </FormField>
        </Visible>
        <Visible when={schedule.frequency === 'weekly'}>
          <FormField
            label={t('weekdayLabel')}
            field={['schedule', 'weekday']}
            layout='vertical'
          >
            <Select
              value={schedule.weekday}
              onValueChange={weekday => updateSchedule({ weekday })}
            >
              <SelectTrigger className='w-full'>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {weekdays.map(day => (
                  <SelectItem
                    key={day.value}
                    value={day.value}
                  >
                    {t('weekday', { day: day.value })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
        </Visible>
        <Visible when={schedule.frequency === 'monthly'}>
          <FormField
            label={t('monthDay')}
            field={['schedule', 'monthDay']}
            description={t('monthDayHint')}
            layout='vertical'
          >
            <Input
              type='number'
              className='max-w-48'
              min={1}
              max={28}
              value={schedule.monthDay}
              onChange={event => updateSchedule({ monthDay: clampScheduleInteger(Number(event.target.value), 1, 28) })}
            />
          </FormField>
        </Visible>
      </div>
      <SchedulePreviewDescription
        expression={scheduleToCron(schedule)}
        enabled={enabled}
      />
    </fieldset>
  )
}
