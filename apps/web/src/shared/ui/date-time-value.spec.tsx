import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderWithLocale } from '@/test/i18n'
import { DateTimeValue } from './date-time-value'

describe('date and time precision', () => {
  it('preserves audit seconds and exact timestamp while using a single readable date', () => {
    render(
      <DateTimeValue
        value='2026-11-08T09:17:19.369Z'
        showSeconds
      />
    )
    const time = screen.getByLabelText(/2026/)
    expect(time).toHaveTextContent('09:17:19')
    expect(time).toHaveAttribute('datetime', '2026-11-08T09:17:19.369Z')
    expect(time).toHaveAccessibleName('11/8/2026, 9:17:19 AM Coordinated Universal Time')
  })

  it('keeps the compact existing minute precision by default', () => {
    render(
      <DateTimeValue
        value='2026-11-08T09:17:19.369Z'
        compact
      />
    )
    expect(screen.getByText('Nov 8, 2026 · 09:17')).toBeVisible()
  })

  it('writes the date the Polish way', () => {
    renderWithLocale(
      <DateTimeValue
        value='2026-11-08T09:17:19.369Z'
        compact
      />,
      'pl'
    )
    expect(screen.getByText('8 lis 2026 · 09:17')).toBeVisible()
  })

  it('names a missing timestamp', () => {
    renderWithLocale(<DateTimeValue value={null} />, 'pl')
    expect(screen.getByLabelText('Brak zapisanej daty')).toBeInTheDocument()
  })
})
