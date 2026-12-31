import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { pagePath } from '@/shared/navigation/path'
import { DesktopMiniPlayer } from './desktop-mini-player'

it('snaps a drag from the collapsed display to the nearest edge and keeps the edge on resize', () => {
  const onExpandedChange = vi.fn()
  render(
    <TooltipProvider>
      <DesktopMiniPlayer
        name='Maps'
        viewerHref={pagePath('/viewer/devices/[id]', { id: 'maps' })}
        expanded={false}
        canExpand
        onExpandedChange={onExpandedChange}
        onClose={vi.fn()}
      >
        <div />
      </DesktopMiniPlayer>
    </TooltipProvider>
  )
  const card = screen.getByRole('region', { name: 'Maps mini-player' })
  const dragSurface = screen.getByRole('button', { name: 'Expand mini-player' })
  const cancelAnimation = vi.fn()
  const animate = vi.fn(() => ({ cancel: cancelAnimation }))
  const matchMedia = vi.fn(() => ({ matches: false }))
  vi.stubGlobal('matchMedia', matchMedia)
  Object.defineProperty(card, 'animate', { value: animate })
  const capture = vi.fn()
  Object.defineProperty(dragSurface, 'setPointerCapture', { value: capture })
  const pointer = (type: string, clientX: number, clientY: number) => {
    const event = new MouseEvent(type, { bubbles: true, button: 0, clientX, clientY })
    Object.defineProperties(event, { pointerId: { value: 1 }, isPrimary: { value: true } })
    fireEvent(dragSurface, event)
  }
  const width = window.innerWidth
  const height = window.innerHeight
  window.innerWidth = 1200
  window.innerHeight = 800
  fireEvent.resize(window)
  const rect = vi.spyOn(card, 'getBoundingClientRect').mockReturnValue(new DOMRect(992, 492, 200, 300))
  try {
    pointer('pointerdown', 1002, 502)
    expect(capture).toHaveBeenCalledWith(1)
    pointer('pointermove', 38, 260)
    expect(card).toHaveStyle({ left: '28px', top: '250px' })
    pointer('pointerup', 38, 260)
    expect(animate).toHaveBeenCalled()
    matchMedia.mockReturnValue({ matches: true })
    fireEvent.click(dragSurface)
    expect(onExpandedChange).not.toHaveBeenCalled()
    expect(card).toHaveStyle({ left: '24px' })
    expect(Number.parseFloat(card.style.top) + Number.parseFloat(card.style.height)).toBeLessThanOrEqual(
      window.innerHeight - 24
    )
    window.innerWidth = 500
    window.innerHeight = 370
    fireEvent.resize(window)
    expect(cancelAnimation).toHaveBeenCalled()
    expect(card).toHaveStyle({ left: '24px' })
    expect(Number.parseFloat(card.style.top) + Number.parseFloat(card.style.height)).toBeLessThanOrEqual(
      window.innerHeight - 24
    )

    rect.mockReturnValue(new DOMRect(24, 35, 200, 300))
    fireEvent.keyDown(screen.getByRole('button', { name: 'Move mini-player' }), { key: 'ArrowUp', shiftKey: true })
    expect(card).toHaveStyle({ top: '24px', left: '24px' })
    pointer('pointerdown', 30, 40)
    pointer('pointerup', 30, 40)
    fireEvent.click(dragSurface)
    expect(onExpandedChange).toHaveBeenCalledExactlyOnceWith(true)
    expect(animate).toHaveBeenCalledOnce()
  } finally {
    vi.unstubAllGlobals()
    rect.mockRestore()
    window.innerWidth = width
    window.innerHeight = height
  }
})
