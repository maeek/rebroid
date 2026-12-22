import { render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { PageHeader } from './page-header'

vi.mock('next/navigation', () => ({ usePathname: () => '/' }))

describe('page header', () => {
  it.each([
    ['/account/preferences', 'Preferences'],
    ['/automations/runs', 'Runs'],
    ['/admin/docker', 'Docker']
  ] as const)('ends the trail of %s at the page itself, with or without pages above it', (page, name) => {
    render(<PageHeader page={page} />)
    const trail = within(screen.getByRole('navigation', { name: 'breadcrumb' }))
    expect(trail.getByText(name, { selector: '[aria-current="page"]' })).toBeVisible()
    expect(screen.getByRole('heading', { level: 1, name })).toBeInTheDocument()
  })

  it('shows no trail for a header that names no page', () => {
    render(<PageHeader title='Administration' />)
    expect(screen.queryByRole('navigation', { name: 'breadcrumb' })).toBeNull()
  })
})
