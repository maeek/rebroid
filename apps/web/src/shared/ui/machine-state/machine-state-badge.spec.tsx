import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderWithLocale } from '@/test/i18n'
import { MachineStateBadge } from './machine-state-badge'

describe('MachineStateBadge', () => {
  it('shows the label with its reason', () => {
    render(
      <MachineStateBadge
        tone='warning'
        label='Paused'
        reason='By user'
      />
    )
    expect(screen.getByText('Paused (By user)')).toBeInTheDocument()
  })

  it('marks a stale state', () => {
    render(
      <MachineStateBadge
        tone='muted'
        label='Running'
        stale
      />
    )
    expect(screen.getByText('Running · Stale')).toBeInTheDocument()
  })

  it('translates the stale mark', () => {
    renderWithLocale(
      <MachineStateBadge
        tone='muted'
        label='Uruchomiona'
        stale
      />,
      'pl'
    )
    expect(screen.getByText('Uruchomiona · Nieaktualny')).toBeInTheDocument()
  })

  it.each(['icon', 'dot'] as const)('labels the %s variant for assistive technology', variant => {
    render(
      <MachineStateBadge
        tone='danger'
        label='Crashed'
        variant={variant}
      />
    )
    expect(screen.getByRole('img', { name: 'Crashed' })).toBeInTheDocument()
  })

  it('tints the text variant by tone', () => {
    render(
      <MachineStateBadge
        tone='success'
        label='Running'
        variant='text'
      />
    )
    expect(screen.getByText('Running')).toHaveClass('text-success')
  })
})
