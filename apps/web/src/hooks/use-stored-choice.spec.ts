import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useStoredChoice } from './use-stored-choice'

const key = 'test.choice'
const setup = () => renderHook(() => useStoredChoice(key, ['a', 'b'], 'b')).result

beforeEach(() => window.localStorage.clear())
afterEach(() => vi.restoreAllMocks())

it('ignores a stored value that is no choice', () => {
  window.localStorage.setItem(key, 'gone')
  expect(setup().current[0]).toBe('b')
})

it('shows a choice that the browser cannot store, also over an older stored one', () => {
  window.localStorage.setItem(key, 'b')
  const result = setup()
  const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Full', 'QuotaExceededError')
  })
  act(() => result.current[1]('a'))
  expect(result.current[0]).toBe('a')

  setItem.mockRestore()
  act(() => result.current[1]('b'))
  expect(result.current[0]).toBe('b')
  window.localStorage.setItem(key, 'a')
  expect(setup().current[0]).toBe('a')
})
