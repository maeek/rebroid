import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { groupActivityByDay } from './platform-activity'
import { PlatformWorkflowRunsContent } from './platform-workflow-runs'
import type { PlatformActivityItem, PlatformOperationsSnapshot } from '@/shared/contracts/platform-operations'

const snapshot: PlatformOperationsSnapshot = {
  collectedAt: '2026-12-09T10:00:00Z',
  failedCount: 0,
  pendingCount: 0,
  runningCount: 1,
  deviceCount: 3,
  activeRunCount: 0,
  activeRuns: [],
  workflowCatalogAvailable: true
}

const event = (id: number, createdAt: string, overrides: Partial<PlatformActivityItem> = {}): PlatformActivityItem => ({
  id,
  action: 'application.start',
  category: 'application',
  title: 'Start application',
  actor: 'Admin',
  target: 'Selgros',
  outcome: 'success',
  createdAt,
  ...overrides
})

describe('overview activity', () => {
  it('groups events into today, yesterday and older days', () => {
    const now = new Date(2026, 11, 9, 12)
    const groups = groupActivityByDay(
      [
        event(1, new Date(2026, 11, 9, 11).toISOString()),
        event(2, new Date(2026, 11, 9, 8).toISOString()),
        event(3, new Date(2026, 11, 8, 18).toISOString()),
        event(4, new Date(2026, 11, 1, 9).toISOString())
      ],
      now
    )
    expect(groups.map(group => [group.day, group.items.length])).toEqual([
      ['today', 2],
      ['yesterday', 1],
      ['earlier', 1]
    ])
  })
})

describe('overview workflow runs', () => {
  it('says when nothing runs', () => {
    render(<PlatformWorkflowRunsContent snapshot={snapshot} />)
    expect(screen.getByText('No workflows are queued or running.')).toBeVisible()
  })
})
