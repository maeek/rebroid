import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  consoleProtocolKey,
  useConsoleChoice,
  useRemembersConnection,
  useStoredChoice,
  type ConsoleChoice
} from './console-preferences'

const storageKey = consoleProtocolKey('lab-1', 'machine-1')
const setup = (choices: ConsoleChoice[]) =>
  renderHook((shown: ConsoleChoice[]) => useConsoleChoice('lab-1', 'machine-1', shown), { initialProps: choices })

beforeEach(() => window.localStorage.clear())

describe('useConsoleChoice', () => {
  it('keeps a linked connection as the choice of the machine', () => {
    const { result } = setup(['vnc', 'link:a'])
    expect(result.current[0]).toBe('vnc')
    act(() => result.current[1]('link:a'))
    expect(result.current[0]).toBe('link:a')
    expect(window.localStorage.getItem(storageKey)).toBe('link:a')
  })

  it('shows the console while the chosen connection is not there, and forgets nothing', () => {
    window.localStorage.setItem(storageKey, 'link:a')
    const { result, rerender } = setup(['vnc', 'rdp'])
    expect(result.current[0]).toBe('vnc')
    rerender(['vnc', 'rdp', 'link:a'])
    expect(result.current[0]).toBe('link:a')
  })
})

describe('useRemembersConnection', () => {
  it.each([
    ['link:a', true],
    ['rdp', false],
    [null, false]
  ])('answers for the stored choice %s', (stored, expected) => {
    if (stored) window.localStorage.setItem(storageKey, stored)
    expect(renderHook(() => useRemembersConnection('lab-1', 'machine-1')).result.current).toBe(expected)
  })
})

describe('useStoredChoice', () => {
  it('ignores a stored value that is no choice', () => {
    window.localStorage.setItem('test.choice', 'gone')
    const { result } = renderHook(() => useStoredChoice('test.choice', ['a', 'b'], 'b'))
    expect(result.current[0]).toBe('b')
  })
})
