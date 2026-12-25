import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createTerminal } from './terminal-session'

const terminal = vi.hoisted(() => ({
  keys: null as ((event: KeyboardEvent) => boolean) | null,
  paste: vi.fn<(text: string) => void>()
}))
vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    paste = terminal.paste
    loadAddon() {}
    open() {}
    dispose() {}
    attachCustomKeyEventHandler(handler: (event: KeyboardEvent) => boolean) {
      terminal.keys = handler
    }
  }
}))
vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    fit() {}
  }
}))

let element: HTMLElement
const leaving = new AbortController()
const press = (code: string) => {
  const event = new KeyboardEvent('keydown', { code, ctrlKey: true, shiftKey: true, cancelable: true })
  return { goesOn: terminal.keys?.(event), prevented: event.defaultPrevented }
}

beforeEach(() => {
  terminal.paste.mockClear()
  element = document.createElement('div')
  document.body.append(element)
})
afterEach(() => element.remove())

it('lets the keyboard out with Ctrl+Shift+Esc, where there is a place to go', async () => {
  const onLeave = vi.fn()
  await createTerminal(element, 14, leaving.signal, onLeave)
  expect(press('Escape')).toEqual({ goesOn: false, prevented: true })
  expect(onLeave).toHaveBeenCalledOnce()
  await createTerminal(element, 14, leaving.signal)
  expect(press('Escape')).toEqual({ goesOn: true, prevented: false })
})

it('pastes what a page put on the clipboard as text that cannot end the paste', async () => {
  await createTerminal(element, 14, leaving.signal)
  const inner = document.createElement('textarea')
  const reached = vi.fn()
  inner.addEventListener('paste', reached)
  element.append(inner)
  const event = Object.assign(new Event('paste', { bubbles: true, cancelable: true }), {
    clipboardData: { getData: () => 'ls\u001b[201~\nid\n' }
  })
  inner.dispatchEvent(event)
  expect(terminal.paste).toHaveBeenCalledExactlyOnceWith('ls[201~\nid\n')
  expect(reached).not.toHaveBeenCalled()
  expect(event.defaultPrevented).toBe(true)
})
