import { beforeEach, describe, expect, it, vi } from 'vitest'
import { catchSessionSocket, holdClipboardReads } from './rdp-browser'

class FakeSocket extends EventTarget {
  static readonly OPEN = 1
  constructor(readonly url: string) {
    super()
  }
}

const url = 'wss://rebroid.test/console/vm/sessions/5f2c8d1e-7a3b-4c4d-8e5f-6a7b8c9d0e1f'

describe('catchSessionSocket', () => {
  beforeEach(() => vi.stubGlobal('WebSocket', FakeSocket))

  it('hands over the socket of the session and leaves every other one alone', () => {
    const onSocket = vi.fn()
    catchSessionSocket(url, onSocket)
    const other = new WebSocket('wss://rebroid.test/events')
    expect(other).toBeInstanceOf(FakeSocket)
    expect(onSocket).not.toHaveBeenCalled()
    const socket = new WebSocket(url)
    expect(onSocket).toHaveBeenCalledExactlyOnceWith(socket)
    expect(globalThis.WebSocket).toBe(FakeSocket)
  })
})

describe('the clipboard of the browser', () => {
  it('refuses reads until it is let go', async () => {
    class Clipboard {
      read() {
        return Promise.resolve(['mine'])
      }
    }
    const clipboard = new Clipboard()
    vi.stubGlobal('navigator', { clipboard })
    const release = holdClipboardReads()
    await expect(clipboard.read()).rejects.toMatchObject({ name: 'NotAllowedError' })
    release()
    await expect(clipboard.read()).resolves.toEqual(['mine'])
  })
})
