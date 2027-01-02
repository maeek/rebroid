import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { stubViewport } from '@/shared/testing/viewport'
import { PageActionBar } from './page-action-bar'

const bar = (key: string) => (
  <PageActionBar
    key={key}
    page='/machines/vm/[hostId]/[uuid]'
  >
    {key}
  </PageActionBar>
)

const entranceDelay = () => screen.getByRole('toolbar').style.getPropertyValue('--takeover-entrance-delay')

describe('PageActionBar', () => {
  afterEach(() => vi.useRealTimers())

  it('goes on with the entrance of the bar it replaces, and starts its own after the navigation was back', () => {
    vi.useFakeTimers()
    stubViewport('phone')
    // Away from the bars of other tests, which share the module.
    vi.advanceTimersByTime(3_600_000)
    const view = render(bar('skeleton'))
    expect(entranceDelay()).toBe('0ms')

    vi.advanceTimersByTime(1500)
    view.rerender(bar('page'))
    expect(entranceDelay()).toBe('-1500ms')

    view.rerender(<div />)
    vi.advanceTimersByTime(1000)
    view.rerender(bar('another page'))
    expect(entranceDelay()).toBe('0ms')
  })
})
