import { render, screen } from '@testing-library/react'
import { usePathname } from 'next/navigation'
import { expect, it, vi } from 'vitest'
import { DeviceShortcutRow } from './device-shortcut-row'
import type { DeviceShortcut } from '@/shared/contracts/workflow-shortcut'

vi.mock('next/navigation', () => ({ usePathname: vi.fn(), useRouter: () => ({ push: vi.fn() }) }))

const shortcut: DeviceShortcut = {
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

it.each([
  ['/machines/android/maps', true],
  ['/machines/android/maps/files', true],
  ['/machines/android/maps-2', false]
])('is current on every section of its device (%s: %s)', (pathname, current) => {
  vi.mocked(usePathname).mockReturnValue(pathname)
  render(
    <DeviceShortcutRow
      shortcut={shortcut}
      onEdit={vi.fn()}
      onRemove={vi.fn()}
      onToggle={vi.fn()}
      selected={false}
      selecting={false}
    />
  )
  expect(screen.getByRole('link', { name: /Maps/, current: current ? 'page' : false })).toBeVisible()
})
