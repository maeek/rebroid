import { useState, type ReactElement } from 'react'
import { fireEvent, render as renderTree, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { cronToSchedule, defaultSchedule, scheduleToCron } from '@/shared/model/automation-schedule'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { ScheduleEditor } from './schedule-editor'
import type { ScheduleDraft } from '@/shared/model/automation-schedule'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))

const render = (ui: ReactElement) => renderTree(ui, { wrapper: QueryClientWrapper })

describe('ScheduleEditor', () => {
  it('previews the selected cron expression in the scheduler zone and the browser zone', async () => {
    const nextRunAt = '2026-12-10T02:00:00.000Z'
    vi.mocked(getBff).mockResolvedValue({ nextRunAt, timeZone: 'Europe/Warsaw' })
    render(
      <ScheduleEditor
        schedule={defaultSchedule}
        onScheduleChange={vi.fn()}
      />
    )
    expect(await screen.findByText('Schedule time zone: Europe/Warsaw')).toBeVisible()
    expect(screen.getByRole('time')).toHaveAttribute('dateTime', nextRunAt)
    expect(getBff).toHaveBeenCalledWith('/api/bff/schedules/preview?cronExpression=0+3+*+*+*', expect.any(AbortSignal))
  })

  it('labels every frequency-specific control and keeps interval bounds', () => {
    const onChange = vi.fn()
    render(
      <ScheduleEditor
        schedule={{ ...defaultSchedule, frequency: 'hourly' }}
        onScheduleChange={onChange}
      />
    )
    expect(screen.getByRole('combobox', { name: 'Frequency' })).toBeVisible()
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Interval (hours)' }), { target: { value: '30' } })
    expect(onChange).toHaveBeenCalledWith({ intervalHours: 24, originalCron: undefined })
  })

  it('shows a custom cron expression until the operator replaces it', () => {
    const expression = '15 9 * * MON-FRI'
    function Harness() {
      const [schedule, setSchedule] = useState(() => cronToSchedule(expression))
      return (
        <>
          <output>{scheduleToCron(schedule)}</output>
          <ScheduleEditor
            schedule={schedule}
            onScheduleChange={patch => setSchedule(current => ({ ...current, ...patch }))}
          />
        </>
      )
    }

    render(<Harness />)
    expect(screen.getByLabelText('Cron expression')).toHaveValue(expression)
    expect(screen.getByRole('status')).toHaveTextContent(expression)
    fireEvent.click(screen.getByRole('button', { name: 'Replace schedule' }))
    expect(screen.getByRole('combobox', { name: 'Frequency' })).toBeVisible()
    expect(screen.getByRole('status')).toHaveTextContent('0 3 * * *')
  })

  it('retains time and monthly drafts across frequency changes', () => {
    function Harness() {
      const [schedule, setSchedule] = useState<ScheduleDraft>({
        ...defaultSchedule,
        frequency: 'monthly',
        monthDay: 18,
        time: '08:15'
      })
      return (
        <>
          <button
            onClick={() =>
              setSchedule(value => ({ ...value, frequency: value.frequency === 'weekly' ? 'monthly' : 'weekly' }))
            }
          >
            Change frequency
          </button>
          <ScheduleEditor
            schedule={schedule}
            onScheduleChange={patch => setSchedule(value => ({ ...value, ...patch }))}
          />
        </>
      )
    }
    render(<Harness />)
    expect(screen.getByLabelText('Time')).toHaveValue('08:15')
    expect(screen.getByRole('spinbutton', { name: 'Day of month' })).toHaveValue(18)
    fireEvent.click(screen.getByRole('button', { name: 'Change frequency' }))
    expect(screen.getByRole('combobox', { name: 'Day of week' })).toBeVisible()
    expect(screen.queryByRole('spinbutton', { name: 'Day of month' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Change frequency' }))
    expect(screen.getByRole('spinbutton', { name: 'Day of month' })).toHaveValue(18)
    expect(screen.getByLabelText('Time')).toHaveValue('08:15')
  })
})
