import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { syncConsoleClipboard, type ClipboardOffer } from './console-clipboard-sync'

const writeText = vi.fn()
const readText = vi.fn()
const permission = vi.fn()

let stop: (() => void) | undefined

const setUp = ({
  platform = 'Linux x86_64',
  enabled = true,
  offerOf
}: { platform?: string; enabled?: boolean; offerOf?: () => ClipboardOffer | null } = {}) => {
  Object.defineProperty(navigator, 'platform', { configurable: true, value: platform })
  const element = document.createElement('div')
  const canvas = document.createElement('canvas')
  canvas.tabIndex = -1
  element.append(canvas)
  document.body.append(element)
  /** What noVNC would send itself. */
  const passed = vi.fn()
  canvas.addEventListener('keydown', event => passed(event.code))
  const guest: string[] = []
  const state = { enabled }
  const sync = syncConsoleClipboard({
    element,
    enabled: () => state.enabled,
    paste: text => void guest.push(`text:${text}`),
    offerOf,
    sendKey: ({ code }, down) => guest.push(`${down ? '+' : '-'}${code}`)
  })
  stop = () => {
    sync.stop()
    element.remove()
  }
  const key = (type: 'keydown' | 'keyup', code: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent(type, { bubbles: true, cancelable: true, code, ...init })
    canvas.dispatchEvent(event)
    return event
  }
  const browserPastes = (text: string) => {
    const event = new Event('paste', { bubbles: true, cancelable: true })
    Object.assign(event, { clipboardData: { getData: () => text } })
    document.dispatchEvent(event)
  }
  return { canvas, passed, guest, state, sync, key, browserPastes }
}

beforeEach(() => {
  vi.useFakeTimers()
  writeText.mockReset().mockResolvedValue(undefined)
  readText.mockReset().mockResolvedValue('')
  permission.mockReset().mockRejectedValue(new TypeError('Not a permission here.'))
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText, readText } })
  Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query: permission } })
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
})

afterEach(() => {
  stop?.()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('to the guest', () => {
  it('hands over what the browser pastes, then the shortcut', () => {
    const { key, passed, guest, browserPastes } = setUp()
    key('keydown', 'ControlLeft', { key: 'Control', ctrlKey: true })
    const event = key('keydown', 'KeyV', { key: 'v', ctrlKey: true })
    // The browser pastes only what nobody prevented.
    expect(event.defaultPrevented).toBe(false)
    expect(passed).not.toHaveBeenCalledWith('KeyV')
    browserPastes('hello\r\nworld')
    expect(guest).toEqual(['text:hello\nworld'])
    vi.advanceTimersByTime(60)
    expect(guest.slice(1)).toEqual(['+ControlLeft', '+KeyV', '-KeyV'])
  })

  it('releases a modifier the person let go of before the text came', () => {
    const { key, guest, browserPastes } = setUp()
    key('keydown', 'ControlRight', { key: 'Control', ctrlKey: true })
    key('keydown', 'KeyV', { key: 'v', ctrlKey: true })
    browserPastes('hello')
    key('keyup', 'ControlRight', { key: 'Control' })
    vi.advanceTimersByTime(60)
    expect(
      guest
        .filter(entry => entry.startsWith('+'))
        .map(entry => entry.slice(1))
        .toSorted()
    ).toEqual(
      guest
        .filter(entry => entry.startsWith('-'))
        .map(entry => entry.slice(1))
        .toSorted()
    )
  })

  it('presses the shortcut even when the browser pastes nothing', () => {
    const { key, guest } = setUp()
    key('keydown', 'ControlLeft', { key: 'Control', ctrlKey: true })
    key('keydown', 'KeyV', { key: 'v', ctrlKey: true })
    vi.advanceTimersByTime(200)
    expect(guest).toEqual(['+ControlLeft', '+KeyV', '-KeyV'])
  })

  it('does not give the guest the text it has already', () => {
    const { key, guest, sync, browserPastes } = setUp()
    sync.received('from the guest')
    key('keydown', 'ControlLeft', { key: 'Control', ctrlKey: true })
    key('keydown', 'KeyV', { key: 'v', ctrlKey: true })
    browserPastes('from the guest')
    vi.advanceTimersByTime(60)
    expect(guest).toEqual(['+ControlLeft', '+KeyV', '-KeyV'])
  })

  it('leaves what the guest copied last until the person was elsewhere', () => {
    const { canvas, key, guest, sync, browserPastes } = setUp()
    const paste = () => {
      key('keydown', 'ControlLeft', { key: 'Control', ctrlKey: true })
      key('keydown', 'KeyV', { key: 'v', ctrlKey: true })
      browserPastes('older')
      vi.advanceTimersByTime(60)
    }
    canvas.focus()
    sync.received(null)
    paste()
    expect(guest).not.toContain('text:older')
    window.dispatchEvent(new Event('blur'))
    paste()
    expect(guest).toContain('text:older')
  })

  it('waits with the keys until a slow guest has what it was given, and gives the same files again later', async () => {
    let settle = () => {}
    const give = vi.fn(() => new Promise<void>(resolve => (settle = resolve)))
    const { key, guest, browserPastes } = setUp({ offerOf: () => ({ id: 'files:a', give }) })
    const paste = () => {
      key('keydown', 'ControlLeft', { key: 'Control', ctrlKey: true })
      key('keydown', 'KeyV', { key: 'v', ctrlKey: true })
      browserPastes('')
    }
    paste()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(guest).toEqual([])
    settle()
    await vi.advanceTimersByTimeAsync(60)
    expect(guest).toEqual(['+ControlLeft', '+KeyV', '-KeyV'])
    paste()
    expect(give).toHaveBeenCalledOnce()
    window.dispatchEvent(new Event('blur'))
    paste()
    expect(give).toHaveBeenCalledTimes(2)
  })

  it('turns Command into Ctrl for copy and paste on an Apple keyboard', () => {
    const { key, passed, guest, browserPastes } = setUp({ platform: 'MacIntel' })
    key('keydown', 'MetaLeft', { key: 'Meta', metaKey: true })
    key('keydown', 'KeyC', { key: 'c', metaKey: true })
    expect(guest).toEqual(['+ControlLeft', '-MetaLeft', '+KeyC', '-KeyC', '+MetaLeft', '-ControlLeft'])
    guest.length = 0
    key('keydown', 'KeyV', { key: 'v', metaKey: true })
    browserPastes('hello')
    vi.advanceTimersByTime(60)
    expect(guest).toEqual(['text:hello', '+ControlLeft', '-MetaLeft', '+KeyV', '-KeyV', '+MetaLeft', '-ControlLeft'])
    // Another shortcut with Command, and Option for a letter such as ł, stay the guest's.
    key('keydown', 'KeyL', { key: 'l', metaKey: true })
    key('keydown', 'KeyL', { key: 'ł', altKey: true })
    expect(passed.mock.calls.filter(([code]) => code === 'KeyL')).toHaveLength(2)
  })

  it('hands over the text at focus where the browser may read it', async () => {
    permission.mockResolvedValue({ state: 'granted' })
    readText.mockResolvedValue('copied elsewhere')
    const { canvas, guest } = setUp()
    canvas.focus()
    await vi.waitFor(() => expect(guest).toEqual(['text:copied elsewhere']))
  })

  it('does not ask a browser that would show a prompt at every focus', async () => {
    const { canvas } = setUp()
    canvas.focus()
    await vi.advanceTimersByTimeAsync(10)
    expect(readText).not.toHaveBeenCalled()
  })

  it('leaves every key to noVNC while it is off', () => {
    const { key, passed, guest } = setUp({ enabled: false })
    key('keydown', 'ControlLeft', { key: 'Control', ctrlKey: true })
    key('keydown', 'KeyV', { key: 'v', ctrlKey: true })
    vi.advanceTimersByTime(200)
    expect(passed).toHaveBeenCalledWith('KeyV')
    expect(guest).toEqual([])
  })
})

describe('to the browser', () => {
  it('writes what the guest copied while the person works in it', () => {
    const { canvas, sync } = setUp()
    sync.received('ignored without the focus')
    expect(writeText).not.toHaveBeenCalled()
    canvas.focus()
    sync.received('from the guest')
    expect(writeText).toHaveBeenCalledWith('from the guest')
  })

  it('writes it with the next key where the browser wants one', async () => {
    writeText.mockRejectedValueOnce(new DOMException('No user gesture.', 'NotAllowedError'))
    const { canvas, sync, key } = setUp()
    canvas.focus()
    sync.received('from the guest')
    await vi.advanceTimersByTimeAsync(1)
    key('keydown', 'KeyA', { key: 'a' })
    expect(writeText).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    key('keydown', 'KeyB', { key: 'b' })
    expect(writeText).toHaveBeenCalledTimes(2)
  })

  it('writes nothing while it is off', () => {
    const { canvas, sync } = setUp({ enabled: false })
    canvas.focus()
    sync.received('from the guest')
    expect(writeText).not.toHaveBeenCalled()
  })
})
