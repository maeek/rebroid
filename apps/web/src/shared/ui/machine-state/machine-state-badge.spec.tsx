import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MachineStateBadge } from './machine-state-badge'

describe('MachineStateBadge', () => {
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
