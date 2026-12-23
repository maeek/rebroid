// @vitest-environment jsdom

import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useMarkIdentity } from '@/shared/ui/document-identity'
import { LivingMark } from './living-mark'
import type { MarkSubject } from './mark-subject'

type Played = { onfinish: (() => void) | null }
let played: Played[] = []

beforeEach(() => {
  vi.useFakeTimers()
  played = []
  Element.prototype.animate = vi.fn(() => {
    const animation = { onfinish: null, cancel: vi.fn() }
    played.push(animation)
    return animation as unknown as Animation
  })
})

afterEach(() => {
  vi.useRealTimers()
  Reflect.deleteProperty(Element.prototype, 'animate')
})

const Page = ({ subject }: { subject: MarkSubject | null }) => {
  useMarkIdentity(subject)
  return null
}

const Shell = ({ subject }: { subject: MarkSubject | null }) => (
  <>
    <LivingMark />
    <Page subject={subject} />
  </>
)

/** Lets the patience run out, then ends every scene that started. */
const arrive = () => {
  act(() => vi.runAllTimers())
  act(() => {
    for (const animation of played) animation.onfinish?.()
  })
}

/* eslint-disable testing-library/no-container, testing-library/no-node-access -- The mark is decorative, so it has no role to query. */
it('turns into the machine of the page and back into the mark after it', () => {
  const { container, rerender } = render(<Shell subject={null} />)
  const mark = container.querySelector('[data-slot=living-mark]')
  expect(mark).not.toHaveAttribute('data-subject')

  rerender(<Shell subject='android' />)
  expect(mark).toHaveAttribute('data-subject', 'android')
  arrive()
  expect(mark).toHaveAttribute('data-subject', 'android')

  rerender(<Shell subject={null} />)
  arrive()
  expect(mark).not.toHaveAttribute('data-subject')
})

it('goes back to the mark before it turns into another machine', () => {
  const { container, rerender } = render(<Shell subject='android' />)
  const mark = container.querySelector('[data-slot=living-mark]')
  rerender(<Shell subject='docker' />)
  expect(mark).toHaveAttribute('data-subject', 'android')
  expect(container.querySelector('[data-actor=glyph]')).toBeNull()
  arrive()
  expect(mark).toHaveAttribute('data-subject', 'docker')
  expect(container.querySelector('[data-actor=glyph] svg')).not.toBeNull()
})

it('stays as it is between two pages about the same kind of machine', () => {
  const { rerender } = render(<Shell subject='linux' />)
  const scene = played.length
  rerender(<Shell subject={null} />)
  act(() => vi.advanceTimersByTime(100))
  rerender(<Shell subject='linux' />)
  arrive()
  expect(played).toHaveLength(scene)
})

it('finishes its way home before it turns into the same machine again', () => {
  const { container, rerender } = render(<Shell subject='linux' />)
  const scene = played.length
  rerender(<Shell subject={null} />)
  act(() => vi.advanceTimersByTime(1000))
  expect(played).toHaveLength(scene * 2)
  rerender(<Shell subject='linux' />)
  expect(played).toHaveLength(scene * 2)
  arrive()
  expect(played).toHaveLength(scene * 3)
  expect(container.querySelector('[data-slot=living-mark]')).toHaveAttribute('data-subject', 'linux')
})
