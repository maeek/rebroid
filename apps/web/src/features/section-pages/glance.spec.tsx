import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { BackupsGlance, HealthGlance, MaintenanceGlance, SecurityAuditGlance, SpaceGlance } from './glance'

const now = Date.parse('2026-12-30T12:00:00.000Z')

beforeEach(() => {
  vi.useFakeTimers({ now })
})

afterEach(() => {
  vi.useRealTimers()
})

it('says when the next maintenance task runs and which one it is', () => {
  render(
    <MaintenanceGlance
      failed={0}
      next={{ key: null, name: 'Prune images', at: '2026-12-30T15:00:00.000Z' }}
    />
  )
  expect(screen.getByText('Next run in 3 hr.')).toBeVisible()
  expect(screen.getByText('Prune images')).toBeVisible()
})

it('puts failed tasks before the next run', () => {
  render(
    <MaintenanceGlance
      failed={2}
      next={null}
    />
  )
  expect(screen.getByText('2 tasks failed')).toBeVisible()
})

it('says nothing without a next run or a backup', () => {
  const { container } = render(
    <>
      <MaintenanceGlance
        failed={0}
        next={null}
      />
      <BackupsGlance
        state='idle'
        lastAt={null}
      />
    </>
  )
  expect(container).toBeEmptyDOMElement()
})

it('says how old the last backup is, also after a failure', () => {
  render(
    <BackupsGlance
      state='failed'
      lastAt='2026-12-28T12:00:00.000Z'
    />
  )
  expect(screen.getByText('Last backup failed')).toBeVisible()
  expect(screen.getByText('Last backup 2 days ago')).toBeVisible()
})

it('says in words what the ring of a disk draws', () => {
  render(
    <SpaceGlance
      freeBytes={50 * 1024 ** 3}
      totalBytes={1000 * 1024 ** 3}
    />
  )
  expect(screen.getByText('95%')).toBeVisible()
  expect(screen.getByText(/ free$/)).toBeVisible()
})

it('shows the state of the system and how many parts have a problem', () => {
  render(
    <HealthGlance
      status='degraded'
      problems={2}
    />
  )
  expect(screen.getByText('Degraded')).toBeVisible()
  expect(screen.getByText('2 parts have a problem')).toBeVisible()
})

it('shows the risk score with its level', () => {
  render(<SecurityAuditGlance checks={[{ status: 'attention' }, { status: 'in_place' }]} />)
  expect(screen.getByText('Risk score 25 out of 100, Moderate risk')).toBeInTheDocument()
  expect(screen.getByText('25')).toBeVisible()
})
