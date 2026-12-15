import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { OverviewStatus } from './overview-status'
import { groupActivityByDay, PlatformActivityContent } from './platform-activity'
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

describe('overview status line', () => {
  it('reads all clear with the platform running count', () => {
    render(
      <OverviewStatus
        administrator
        snapshot={snapshot}
      />
    )
    expect(screen.getByText('All clear')).toBeVisible()
    expect(screen.getByText('1 of 3 virtual devices running')).toBeVisible()
  })

  it('links failures and work in progress', () => {
    render(
      <OverviewStatus
        administrator
        snapshot={{ ...snapshot, failedCount: 2, pendingCount: 1 }}
      />
    )
    expect(screen.getByRole('link', { name: '2 devices need attention' })).toHaveAttribute(
      'href',
      '/devices?status=error'
    )
    expect(screen.getByRole('link', { name: '1 in progress' })).toHaveAttribute('href', '/devices?status=working')
    expect(screen.queryByText('All clear')).toBeNull()
  })

  it('counts platform alerts instead of reading all clear', () => {
    render(
      <OverviewStatus
        administrator
        snapshot={snapshot}
        alerts={{ issues: 2, tone: 'danger' }}
      />
    )
    expect(screen.getByRole('link', { name: '2 alerts' })).toHaveAttribute('href', '#overview-alerts')
    expect(screen.queryByText('All clear')).toBeNull()
  })

  it('summarises recent devices for members', () => {
    render(
      <OverviewStatus
        administrator={false}
        apps={[
          { id: 'a', name: 'A', openedAt: 1, status: 'running' },
          { id: 'b', name: 'B', openedAt: 2, status: 'stopped' }
        ]}
      />
    )
    expect(screen.getByText('1 running now')).toBeVisible()
  })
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
    expect(groups.map(group => [group.label, group.items.length])).toEqual([
      ['Today', 2],
      ['Yesterday', 1],
      [expect.stringContaining('1'), 1]
    ])
  })

  it('marks failed events and names the actor', () => {
    render(<PlatformActivityContent items={[event(1, new Date().toISOString(), { outcome: 'failure' })]} />)
    expect(screen.getByText(/Start application/)).toBeVisible()
    expect(screen.getByText('Failed · by Admin')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Audit log' })).toHaveAttribute('href', '/security/audit-log')
  })
})

describe('overview workflow runs', () => {
  it('lists active runs with links to their traces', () => {
    render(
      <PlatformWorkflowRunsContent
        snapshot={{
          ...snapshot,
          activeRunCount: 1,
          activeRuns: [{ id: 'r', name: 'Set wallpaper', impact: 'Running', href: '/automations/w/traces?run=r' }]
        }}
      />
    )
    expect(screen.getByText('run active')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Set wallpaper' })).toHaveAttribute('href', '/automations/w/traces?run=r')
  })

  it('says when nothing runs', () => {
    render(<PlatformWorkflowRunsContent snapshot={snapshot} />)
    expect(screen.getByText('No workflows are queued or running.')).toBeVisible()
  })
})
