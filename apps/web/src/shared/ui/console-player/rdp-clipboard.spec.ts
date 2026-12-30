import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRdpClipboard, rdpOfferOf, readClipboard, writeClipboard, type ClipboardContent } from './rdp-clipboard'

afterEach(() => vi.unstubAllGlobals())

/** The backend of IronRDP, as far as its clipboard goes. */
const createBackend = () => {
  const guest = { copies: (_data: unknown) => {}, asks: () => {}, sent: [] as [string, unknown][][] }
  class ClipboardData {
    readonly content: [string, unknown][] = []
    addText(type: string, text: string) {
      this.content.push([type, text])
    }
    addBinary(type: string, bytes: Uint8Array) {
      this.content.push([type, bytes])
    }
    isEmpty() {
      return this.content.length === 0
    }
    items() {
      return this.content.map(([type, value]) => ({ mimeType: () => type, value: () => value }))
    }
  }
  class SessionBuilder {
    remoteClipboardChangedCallback(callback: (data: unknown) => void) {
      guest.copies = callback
      return this
    }
    forceClipboardUpdateCallback(callback: () => void) {
      guest.asks = callback
      return this
    }
    async connect() {
      return { onClipboardPaste: async ({ content }: ClipboardData) => void guest.sent.push(content) }
    }
  }
  const backend = { SessionBuilder, ClipboardData }
  return { backend: backend as unknown as Parameters<typeof createRdpClipboard>[0], ClipboardData, guest }
}

const connect = async (follows: boolean) => {
  const { backend, ClipboardData, guest } = createBackend()
  const onCopied = vi.fn<(content: ClipboardContent, written: boolean) => void>()
  const state = { follows }
  const clipboard = createRdpClipboard(backend, { follows: () => state.follows, onCopied })
  const component = { changed: vi.fn(), update: vi.fn() }
  const builder = new clipboard.module.SessionBuilder()
  builder.remoteClipboardChangedCallback(component.changed)
  builder.forceClipboardUpdateCallback(component.update)
  await builder.connect()
  const copied = new ClipboardData()
  copied.addText('text/plain', 'from the computer')
  return { clipboard, component, copied, guest, onCopied, state }
}

describe('the clipboard of a session', () => {
  it('stays with the component while the browser lets the page read its clipboard', async () => {
    const { component, copied, guest, onCopied } = await connect(true)
    guest.copies(copied)
    guest.asks()
    expect(component.changed).toHaveBeenCalledExactlyOnceWith(copied)
    expect(component.update).toHaveBeenCalledOnce()
    expect(onCopied).toHaveBeenCalledExactlyOnceWith(new Map([['text/plain', 'from the computer']]), true)
    expect(guest.sent).toEqual([])
  })

  it('is the page’s own otherwise, also when the person takes the permission back', async () => {
    const { clipboard, component, copied, guest, onCopied, state } = await connect(true)
    state.follows = false
    guest.copies(copied)
    guest.asks()
    expect(component.changed).not.toHaveBeenCalled()
    expect(component.update).not.toHaveBeenCalled()
    expect(onCopied).toHaveBeenCalledExactlyOnceWith(expect.any(Map), false)
    await clipboard.give(new Map([['text/plain', 'mine']]))
    guest.asks()
    expect(guest.sent).toEqual([[], [['text/plain', 'mine']], [['text/plain', 'mine']]])
    await expect(clipboard.give(new Map())).rejects.toThrow('empty')
  })
})

describe('what a paste gives the computer', () => {
  const pasted = (text: Record<string, string>, files: File[] = []) =>
    ({ files, getData: (type: string) => text[type] ?? '' }) as unknown as DataTransfer
  const picture = new File([new Uint8Array([1, 2])], 'image.png', { type: 'image/png' })
  const offer = (data: DataTransfer, follows = false) => {
    const give = vi.fn<(content: ClipboardContent) => Promise<void>>(async () => undefined)
    const giveFiles = vi.fn()
    return { give, giveFiles, offered: rdpOfferOf(data, { give: follows ? null : give, giveFiles }) }
  }

  it('is text with its formatting and picture', async () => {
    const { give, offered } = offer(pasted({ 'text/plain': 'a\r\nb', 'text/html': '<b>a b</b>' }, [picture]))
    expect(offered?.id).toBe('a\nb')
    await offered?.give()
    expect(give).toHaveBeenCalledExactlyOnceWith(
      new Map<string, unknown>([
        ['text/plain', 'a\r\nb'],
        ['text/html', '<b>a b</b>'],
        ['image/png', new Uint8Array([1, 2])]
      ])
    )
  })

  it('is a picture alone', async () => {
    const { give, giveFiles, offered } = offer(pasted({}, [picture]))
    await offered?.give()
    expect(give).toHaveBeenCalledExactlyOnceWith(new Map([['image/png', new Uint8Array([1, 2])]]))
    expect(giveFiles).not.toHaveBeenCalled()
  })

  it.each([true, false])('is files, whether or not the component sends the rest (%s)', async follows => {
    const data = pasted({ 'text/plain': '/home/anna/may.pdf' }, [new File(['a'], 'may.pdf')])
    const { give, giveFiles, offered } = offer(data, follows)
    await offered?.give()
    expect(giveFiles).toHaveBeenCalledExactlyOnceWith(data, offered?.id)
    expect(give).not.toHaveBeenCalled()
  })

  it('is nothing where the component sends it, or where there is none', () => {
    expect(offer(pasted({ 'text/plain': 'a' }), true).offered).toBeNull()
    expect(offer(pasted({})).offered).toBeNull()
  })
})

describe('the clipboard of the browser', () => {
  class FakeItem {
    constructor(readonly items: Record<string, Blob>) {}
    get types() {
      return Object.keys(this.items)
    }
    async getType(type: string) {
      return this.items[type]
    }
  }

  it('gets the text, its formatting and the picture, and gives them back', async () => {
    const written: FakeItem[] = []
    vi.stubGlobal('ClipboardItem', FakeItem)
    vi.stubGlobal('navigator', {
      clipboard: { write: async (items: FakeItem[]) => void written.push(...items), read: async () => written }
    })
    const content = new Map([
      ['text/plain', 'a'],
      ['text/html', '<b>a</b>']
    ])
    await writeClipboard(new Map([...content, ['text/rtf', 'no browser takes this']]))
    expect(await readClipboard()).toEqual(content)
  })

  it('gets the text alone where it takes no more, and nothing over plain HTTP', async () => {
    const writeText = vi.fn(async () => undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    await writeClipboard(new Map([['text/plain', 'a']]))
    expect(writeText).toHaveBeenCalledExactlyOnceWith('a')
    vi.stubGlobal('navigator', {})
    await expect(writeClipboard(new Map([['text/plain', 'a']]))).resolves.toBeUndefined()
  })
})
