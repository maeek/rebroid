import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { DesktopFrame, DesktopFrameSlot } from './desktop-frame'

describe('DesktopFrame', () => {
  it('marks the state it draws and shows its content on the screen', () => {
    render(
      <DesktopFrame state='live'>
        <span>glyph</span>
      </DesktopFrame>
    )
    expect(screen.getByText('glyph')).toBeVisible()
    // The frame is a purely visual element without a role to query.
    // eslint-disable-next-line testing-library/no-node-access
    expect(screen.getByText('glyph').closest('[data-slot="desktop-frame"]')).toHaveAttribute('data-state', 'live')
  })

  it('keeps a quiet state off the screen for sighted users and in the accessibility tree', () => {
    render(
      <DesktopFrame
        state='off'
        status={{ label: 'Stopped', tone: 'neutral' }}
      />
    )
    expect(screen.getByText('Stopped')).toHaveClass('sr-only')
  })

  it.each(['warning', 'danger', 'info', 'muted'] as const)('shows a visible %s chip', tone => {
    render(
      <DesktopFrame
        state='idle'
        status={{ label: 'Paused', tone, title: 'Paused (By user)' }}
      />
    )
    expect(screen.getByTitle('Paused (By user)')).toHaveAttribute('data-tone', tone)
  })

  it('centres an overlay on the screen through its slot', () => {
    render(
      <DesktopFrameSlot>
        <button type='button'>Start</button>
      </DesktopFrameSlot>
    )
    expect(screen.getByRole('button', { name: 'Start' })).toBeVisible()
  })
})
