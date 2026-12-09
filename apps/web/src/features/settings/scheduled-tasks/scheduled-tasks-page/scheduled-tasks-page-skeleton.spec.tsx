import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ScheduledTasksPageSkeleton } from './scheduled-tasks-page-skeleton'

describe('ScheduledTasksPageSkeleton', () => {
  it('renders a flat grid skeleton without summary cards', () => {
    render(<ScheduledTasksPageSkeleton />)

    expect(screen.queryByTestId('scheduler-summary-skeleton')).toBeNull()
    expect(screen.getByTestId('scheduler-grid-skeleton')).toBeTruthy()
    expect(screen.getAllByTestId('data-grid-skeleton-row')).toHaveLength(5)
    expect(screen.queryByText('Tasks')).toBeNull()
  })
})
