import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { inventoryLabels } from '@/shared/model/applications/inventory-labels'
import { AppsListEmptyState } from './apps-list-empty-state'
import { AppsListHeader } from './apps-list-header'

describe('app creation affordances', () => {
  it('keeps creation available to authorized users', () => {
    render(<AppsListHeader canCreate />)
    expect(screen.getByRole('link', { name: inventoryLabels.create })).toHaveAttribute(
      'href',
      '/devices/new?kind=managed'
    )
  })

  it('does not offer creation to users without permission', () => {
    render(<AppsListHeader canCreate={false} />)
    expect(screen.queryByRole('link', { name: inventoryLabels.create })).toBeNull()
  })

  it('does not expose a creation link until permissions are known', () => {
    render(<AppsListHeader loading />)
    expect(screen.getByRole('button', { name: inventoryLabels.create })).toBeDisabled()
    expect(screen.queryByRole('link', { name: inventoryLabels.create })).toBeNull()
  })

  it('keeps restricted empty states free of unavailable actions', () => {
    render(
      <>
        <AppsListHeader canCreate={false} />
        <AppsListEmptyState canCreate={false} />
      </>
    )
    expect(screen.queryByRole('link', { name: inventoryLabels.create })).toBeNull()
    expect(
      screen.getByText(`No ${inventoryLabels.managed.toLowerCase()} are available for your account.`)
    ).toBeVisible()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(
      screen.getByRole('heading', { level: 2, name: `No ${inventoryLabels.managed.toLowerCase()} yet` })
    ).toBeVisible()
  })
})
