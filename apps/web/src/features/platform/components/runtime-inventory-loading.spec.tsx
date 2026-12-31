import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { RuntimeInventoryEmptyState } from './platform-resource-scope-filter'

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams()
}))

const oneHost = { hosts: [{ id: 'local', name: 'This host' }], unavailableHosts: [] }

describe('runtime inventory loading geometry', () => {
  it('explains an empty managed inventory and offers the complete host scope', () => {
    const onShowAll = vi.fn()
    const { rerender } = render(
      <RuntimeInventoryEmptyState
        resource='containers'
        ownership='managed'
        grid={oneHost}
        onShowAll={onShowAll}
        onShowAllHosts={vi.fn()}
      />
    )
    expect(screen.getByRole('heading', { name: 'No Rebroid-managed containers' })).toBeVisible()
    expect(screen.getByText('Other Docker containers may be available on this host.')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Show all Docker resources' }))
    expect(onShowAll).toHaveBeenCalledOnce()
    rerender(
      <RuntimeInventoryEmptyState
        resource='containers'
        ownership='all'
        grid={oneHost}
        onShowAll={onShowAll}
        onShowAllHosts={vi.fn()}
      />
    )
    expect(screen.getByRole('heading', { name: 'No Docker containers' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Show all Docker resources' })).toBeNull()
  })
})
