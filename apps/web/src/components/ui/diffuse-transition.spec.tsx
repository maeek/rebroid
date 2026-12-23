import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DiffuseTransition } from './diffuse-transition'

type Started = { keyframes: Keyframe[]; animation: { onfinish: (() => void) | null; cancel: () => void } }
let started: Started[] = []
let reduced = false

const box = (state: string | null, layout?: 'grow' | 'fill') => (
  <DiffuseTransition
    state={state}
    layout={layout}
    gap='1.5rem'
  >
    {state === null ? null : <button type='button'>{state}</button>}
  </DiffuseTransition>
)

beforeEach(() => {
  started = []
  reduced = false
  vi.stubGlobal('matchMedia', () => ({ matches: reduced }))
  Element.prototype.animate = vi.fn((keyframes: Keyframe[]) => {
    const animation = { onfinish: null, cancel: vi.fn() }
    started.push({ keyframes, animation })
    return animation
  }) as never
})

afterEach(() => {
  delete (Element.prototype as Partial<Element>).animate
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('DiffuseTransition', () => {
  it('shows its first content without a transition', () => {
    render(box('Starting'))
    expect(started).toEqual([])
  })

  it('leaves the old content as a copy nobody can reach, until the new one is there', () => {
    const { rerender } = render(box('Starting'))
    rerender(box('Failed'))
    expect(screen.getByRole('button', { name: 'Failed' })).toBeInTheDocument()
    // The copy is on screen, and neither a keyboard nor a screen reader finds it.
    expect(screen.queryByRole('button', { name: 'Starting' })).not.toBeInTheDocument()
    // eslint-disable-next-line testing-library/no-node-access -- `inert` has no query.
    expect(screen.getByText('Starting').closest('[inert]')).not.toBeNull()
    act(() => started.find(({ animation }) => animation.onfinish)?.animation.onfinish?.())
    expect(screen.queryByText('Starting')).not.toBeInTheDocument()
  })

  it('does not blink when only details change', () => {
    const view = (details: string) => <DiffuseTransition state='failed'>{details}</DiffuseTransition>
    const { rerender } = render(view('one'))
    rerender(view('two'))
    expect(started).toEqual([])
  })

  it('swaps at once under reduced motion', () => {
    reduced = true
    const { rerender } = render(box('Starting'))
    rerender(box('Failed'))
    expect(started).toEqual([])
    expect(screen.queryByText('Starting')).not.toBeInTheDocument()
  })

  it('glides to its new height when it is centred over a picture', () => {
    // As tall as its words. The copy that fades out counts for nothing.
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(() =>
      screen.queryByRole('button') ? 80 : 0
    )
    const { rerender } = render(box('Starting', 'fill'))
    rerender(box(null, 'fill'))
    expect(started.map(({ keyframes }) => keyframes)).toContainEqual([{ height: '80px' }, { height: '0px' }])
  })

  it('gives the gap back while it has nothing to say', () => {
    const { container, rerender } = render(box(null))
    // eslint-disable-next-line testing-library/no-node-access -- The frame has no role.
    const frame = container.firstElementChild as HTMLElement
    expect(frame.style.marginBlockEnd).toBe('calc(-1.5rem)')
    rerender(box('Host unreachable'))
    expect(frame.style.marginBlockEnd).toBe('')
  })
})
