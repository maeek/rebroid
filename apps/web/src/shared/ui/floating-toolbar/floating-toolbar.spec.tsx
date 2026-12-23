import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { FloatingToolbar } from './floating-toolbar'

const labels = { toolbar: 'Tools', title: 'Controls', move: 'Move', show: 'Show', hide: 'Hide' }

const renderToolbar = (props: { start?: 'left' | 'center' } = {}) =>
  render(
    <TooltipProvider>
      <FloatingToolbar
        labels={labels}
        actions={<button type='button'>Leave</button>}
        {...props}
      >
        <button type='button'>More</button>
      </FloatingToolbar>
    </TooltipProvider>
  )

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  // The toolbar is 200 × 40 in a screen of 1000 × 500.
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(500)
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(200)
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(40)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('FloatingToolbar', () => {
  it('starts folded with its actions in reach, and opens the rest on request', () => {
    renderToolbar()
    expect(screen.getByRole('button', { name: 'Leave' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'More' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Show' }))
    expect(screen.getByRole('button', { name: 'More' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Hide' }))
    expect(screen.queryByRole('button', { name: 'More' })).not.toBeInTheDocument()
  })

  it('starts in the corner or in the middle, and moves with the arrow keys', () => {
    const corner = renderToolbar()
    expect(screen.getByRole('group', { name: 'Tools' })).toHaveStyle({ left: '0px', top: '0px' })
    corner.unmount()
    renderToolbar({ start: 'center' })
    const toolbar = screen.getByRole('group', { name: 'Tools' })
    expect(toolbar).toHaveStyle({ left: '400px', top: '0px' })
    fireEvent.keyDown(screen.getByRole('button', { name: 'Move' }), { key: 'ArrowRight' })
    expect(Number.parseFloat(toolbar.style.left)).toBeGreaterThan(400)
  })
})
