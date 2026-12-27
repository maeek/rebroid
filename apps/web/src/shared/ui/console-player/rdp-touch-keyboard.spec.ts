// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRdpTouchKeyboard } from './rdp-touch-keyboard'

const start = () => {
  const host = document.createElement('div')
  document.body.append(host)
  const root = host.attachShadow({ mode: 'open' })
  const calls = { setUnicode: vi.fn(), onText: vi.fn(), onKey: vi.fn(), onOpen: vi.fn() }
  const keyboard = createRdpTouchKeyboard({ root, ...calls })
  return { keyboard, input: root.querySelector('input')!, ...calls }
}

describe('the keyboard of a phone on a Remote Desktop', () => {
  const pressed = vi.fn()
  const record = ({ type, key, code }: KeyboardEvent) => pressed(type, key, code)

  beforeEach(() => {
    pressed.mockClear()
    window.addEventListener('keydown', record)
    window.addEventListener('keyup', record)
  })
  afterEach(() => {
    window.removeEventListener('keydown', record)
    window.removeEventListener('keyup', record)
    document.body.replaceChildren()
  })

  it('opens with the focus and says when it closes', () => {
    const { keyboard, input, onOpen, setUnicode } = start()
    keyboard.open()
    expect(onOpen).toHaveBeenLastCalledWith(true)
    expect(setUnicode).toHaveBeenLastCalledWith(true)
    input.blur()
    expect(onOpen).toHaveBeenLastCalledWith(false)
    expect(setUnicode).toHaveBeenLastCalledWith(false)
  })

  it('hands over what is typed once, and empties the field', () => {
    const { input, onText } = start()
    input.value = 'zażółć'
    input.dispatchEvent(new Event('input'))
    input.dispatchEvent(new Event('input'))
    expect(onText.mock.calls).toEqual([['zażółć']])
    expect(input.value).toBe('')
  })

  it('takes the keys that are no characters, and keeps every key event from the component', () => {
    const { input, onKey } = start()
    for (const type of ['keydown', 'keyup'])
      for (const key of ['a', 'Backspace'])
        input.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, composed: true, cancelable: true }))
    expect(onKey.mock.calls).toEqual([[{ keysym: 0xff08, code: 'Backspace' }]])
    expect(pressed).not.toHaveBeenCalled()
  })

  it('sends text as characters, one key event after the other', () => {
    const { keyboard, setUnicode } = start()
    keyboard.sendText('ż1')
    expect(setUnicode).toHaveBeenLastCalledWith(true)
    expect(pressed.mock.calls.map(([type, key]) => `${type} ${key}`)).toEqual([
      'keydown ż',
      'keyup ż',
      'keydown 1',
      'keyup 1'
    ])
  })

  it('sends a shortcut as keys at their places, let go in the opposite order', () => {
    const { keyboard, setUnicode } = start()
    keyboard.sendChord([
      { keysym: 0xffe3, code: 'ControlLeft' },
      { keysym: 0xffff, code: 'Delete' }
    ])
    expect(setUnicode).toHaveBeenCalledWith(false)
    expect(pressed.mock.calls.map(([type, , code]) => `${type} ${code}`)).toEqual([
      'keydown ControlLeft',
      'keydown Delete',
      'keyup Delete',
      'keyup ControlLeft'
    ])
  })
})
