import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MachineViewSkeleton } from './machine-section-loading'

// Rendered without a query client or the machine's frame: a section that read anything here would throw.
describe('MachineViewSkeleton', () => {
  it.each([
    ['health', ['Health', 'Disks', 'Memory']],
    ['snapshots', ['Snapshots']],
    ['recovery', ['Backups']]
  ] as const)('shows the headings of %s before the machine is known', (view, headings) => {
    render(
      <MachineViewSkeleton
        view={view}
        administration
      />
    )
    for (const name of headings) expect(screen.getByRole('heading', { name })).toBeVisible()
  })

  it('keeps the backups to administrators', () => {
    render(<MachineViewSkeleton view='recovery' />)
    expect(screen.queryByRole('heading', { name: 'Backups' })).not.toBeInTheDocument()
  })

  it('offers no snapshot yet', () => {
    render(<MachineViewSkeleton view='snapshots' />)
    expect(screen.getByRole('button')).toBeDisabled()
  })
})
