import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DockerMetricsContent } from './docker-metrics-dashboard'
import type { HistorySample } from './docker-metrics-history'

const counters = { success: 0, errors: 0, timeouts: 0, retries: 0, slow: 0 }
const sample = (second: number, read: number, errors: number | null = 0): HistorySample => ({
  collectedAt: `2026-12-09T10:00:${String(second).padStart(2, '0')}Z`,
  timestamp: `10:00:${second}`,
  read,
  mutation: 0,
  long: 0,
  queued: 0,
  retries: 0,
  errors,
  timeouts: 0,
  slow: 0,
  counters
})

describe('Docker sample columns', () => {
  it('shows a sample breakdown on tap and steps through samples with arrow keys', () => {
    render(
      <DockerMetricsContent
        data={null}
        history={[sample(0, 0, null), sample(5, 2), sample(10, 6, 1)]}
      />
    )
    const load = screen.getByRole('slider', { name: 'Load' })
    expect(load).toHaveAccessibleDescription('Peak 6 over the last 1 minutes.')
    vi.spyOn(load, 'getBoundingClientRect').mockReturnValue({ left: 0, width: 600 } as DOMRect)
    fireEvent.click(load, { clientX: 595 })
    expect(load).toHaveAttribute('aria-valuetext', expect.stringContaining('Reads 6'))
    fireEvent.click(load, { clientX: 585 })
    const tooltip = within(load).getByTestId('sample-tooltip')
    expect(tooltip).toHaveTextContent('10:00:5')
    expect(tooltip).toHaveTextContent('Reads2')
    expect(tooltip).toHaveTextContent('Total2')
    fireEvent.keyDown(load, { key: 'ArrowRight' })
    expect(within(load).getByTestId('sample-tooltip')).toHaveTextContent('Total6')
    fireEvent.keyDown(load, { key: 'Escape' })
    expect(within(load).queryByTestId('sample-tooltip')).toBeNull()
    expect(screen.getByRole('slider', { name: 'Problems' })).toHaveAccessibleDescription(/^Peak 1/)
  })

  it('names an idle strip instead of drawing flat lines', () => {
    render(
      <DockerMetricsContent
        data={null}
        history={[sample(0, 0), sample(5, 0)]}
      />
    )
    expect(screen.getByText('Idle')).toBeVisible()
    expect(screen.getByText('No problems')).toBeVisible()
  })
})
