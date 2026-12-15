import { afterEach, expect, it, vi } from 'vitest'
import { copyText } from './clipboard'

const clipboard = {
  write: vi.fn(async (_items: unknown[]) => undefined),
  writeText: vi.fn(async (_text: string) => undefined)
}

class FakeClipboardItem {
  constructor(readonly items: Record<string, Promise<Blob>>) {}
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it('writes plain text directly', async () => {
  vi.stubGlobal('navigator', { clipboard })
  vi.stubGlobal('ClipboardItem', FakeClipboardItem)
  await copyText('hello')
  expect(clipboard.writeText).toHaveBeenCalledWith('hello')
  expect(clipboard.write).not.toHaveBeenCalled()
})

it('registers a deferred write before the text resolves', async () => {
  vi.stubGlobal('navigator', { clipboard })
  vi.stubGlobal('ClipboardItem', FakeClipboardItem)
  const text = Promise.withResolvers<string>()
  const copying = copyText(text.promise)
  expect(clipboard.write).toHaveBeenCalledOnce()
  text.resolve('later')
  await copying
  const [item] = clipboard.write.mock.calls[0][0] as FakeClipboardItem[]
  expect(await (await item.items['text/plain']).text()).toBe('later')
  expect(clipboard.writeText).not.toHaveBeenCalled()
})

it('rejects with the text error when the deferred text fails', async () => {
  vi.stubGlobal('navigator', { clipboard })
  vi.stubGlobal('ClipboardItem', FakeClipboardItem)
  await expect(copyText(Promise.reject(new Error('denied')))).rejects.toThrow('denied')
})

it('falls back to writeText once the text resolves', async () => {
  vi.stubGlobal('navigator', { clipboard: { writeText: clipboard.writeText } })
  vi.stubGlobal('ClipboardItem', undefined)
  await copyText(Promise.resolve('fallback'))
  expect(clipboard.writeText).toHaveBeenCalledWith('fallback')
})
