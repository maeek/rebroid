import { render, screen } from '@testing-library/react'
import { usePathname } from 'next/navigation'
import { beforeEach, expect, it, vi } from 'vitest'
import { MachineShortcutRow } from './machine-shortcut-row'
import type { MachineShortcut } from '@/shared/contracts/workflow-shortcut'

vi.mock('next/navigation', () => ({ usePathname: vi.fn(), useRouter: () => ({ push: vi.fn() }) }))

const shortcut: MachineShortcut = {
  id: 'shortcut',
  revision: 1,
  schemaVersion: 1,
  createdAt: '',
  updatedAt: '',
  name: 'Maps',
  targetName: 'Maps',
  kind: 'device',
  target: { kind: 'managed', targetDeviceId: 'maps' }
}
const id = 'a0000000-0000-4000-8000-000000000001'

const show = (over: Partial<MachineShortcut> = {}) =>
  render(
    <MachineShortcutRow
      shortcut={{ ...shortcut, ...over }}
      onEdit={vi.fn()}
      onRemove={vi.fn()}
      onToggle={vi.fn()}
      selected={false}
      selecting={false}
    />
  )

beforeEach(() => {
  vi.mocked(usePathname).mockReturnValue('/machines')
})

it('marks a machine that could not be read and still opens it', () => {
  show({ target: { kind: 'remote-desktop', id }, unavailable: true })
  expect(screen.getByRole('link', { name: 'Open Maps. Remote desktop · Unavailable' })).toBeVisible()
})
