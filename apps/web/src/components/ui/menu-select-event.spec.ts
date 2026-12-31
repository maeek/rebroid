import { expect, it, vi } from 'vitest'
import { handleMenuSelect, type MenuSelectEvent } from './menu-select-event'

const selectionEvent = (defaultPrevented: boolean) =>
  ({
    defaultPrevented,
    preventDefault: vi.fn(),
    preventBaseUIHandler: vi.fn()
  }) as unknown as MenuSelectEvent

it.each([false, true])('honors explicit selection cancellation with native defaultPrevented=%s', prevented => {
  const event = selectionEvent(prevented)
  const original = event.preventDefault
  handleMenuSelect(event, selection => selection.preventDefault())
  expect(event.preventBaseUIHandler).toHaveBeenCalledOnce()
  expect(original).toHaveBeenCalledOnce()
  expect(event.preventDefault).toBe(original)
})
