import { render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useTopicChange } from '@/shared/model/live/live-events-provider'
import { FeatureChangeRefresh } from './feature-change-refresh'

const refresh = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
vi.mock('@/shared/model/live/live-events-provider', () => ({ useTopicChange: vi.fn() }))

const change = () => {
  const [topic, onChange] = vi.mocked(useTopicChange).mock.lastCall!
  expect(topic).toBe('features')
  onChange()
}

beforeEach(() => {
  vi.useFakeTimers()
  refresh.mockClear()
})

afterEach(() => {
  vi.useRealTimers()
})

it('renders the page again once, two seconds after the last change', () => {
  render(<FeatureChangeRefresh />)
  change()
  vi.advanceTimersByTime(1_500)
  change()
  vi.advanceTimersByTime(1_999)
  expect(refresh).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1)
  expect(refresh).toHaveBeenCalledTimes(1)
})

it('does nothing once it is gone', () => {
  const { unmount } = render(<FeatureChangeRefresh />)
  change()
  unmount()
  vi.advanceTimersByTime(5_000)
  expect(refresh).not.toHaveBeenCalled()
})
