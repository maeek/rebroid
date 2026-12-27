import { fireEvent, render, screen } from '@testing-library/react'
import { useTranslations } from 'next-intl'
import { expect, it } from 'vitest'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { createCastingSessionColumns } from './casting-sessions-grid'
import type { DisplaySidecarSession } from '@/shared/contracts/diagnostics'

const session = (id: string, lastActivityAt: string, expiresAt: string): DisplaySidecarSession => ({
  id,
  applicationId: 'app-1',
  ownerUserId: 'owner-1',
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
  lastActivityAt,
  expiresAt,
  capabilities: []
})

const sessions = [
  session('session-a', '2026-01-01T00:00:00.000Z', '2026-01-04T00:00:00.000Z'),
  session('session-b', '2026-01-02T00:00:00.000Z', '2026-01-03T00:00:00.000Z'),
  session('session-c', '2026-01-01T12:00:00.000Z', '2026-01-10T00:00:00.000Z')
]

const Grid = () => (
  <DataGrid
    columns={createCastingSessionColumns({
      appsById: new Map(),
      ownerNames: new Map(),
      t: useTranslations('settingsCasting.sessions')
    })}
    data={sessions}
    getRowId={row => row.id}
    sorting={[{ id: 'lastActivityAt', desc: true }]}
  />
)

const order = () =>
  screen
    .getAllByRole('row')
    .filter(row => row.hasAttribute('data-grid-row-index'))
    .map(row => /session-[a-z]/.exec(row.textContent ?? '')?.[0])

it('sorts casting sessions by their times', () => {
  render(<Grid />)
  expect(order()).toEqual(['session-b', 'session-c', 'session-a'])
  fireEvent.click(screen.getByRole('button', { name: 'Expires' }))
  expect(order()).toEqual(['session-b', 'session-a', 'session-c'])
})
