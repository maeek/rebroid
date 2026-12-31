import { render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { BackupsGlance, MaintenanceGlance } from './glance'

const now = Date.parse('2026-12-30T12:00:00.000Z')

beforeEach(() => {
  vi.useFakeTimers({ now })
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
