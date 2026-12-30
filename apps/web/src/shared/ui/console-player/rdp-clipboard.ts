import { filesPrefix, plainLines, type ClipboardOffer } from './console-clipboard-sync'

/** What a session has on its clipboard, as IronRDP's `ClipboardData`. Only `rdp-screen` may import the package. */
type SessionClipboard = {
  addText: (type: string, text: string) => void
  addBinary: (type: string, bytes: Uint8Array) => void
  isEmpty: () => boolean
  items: () => { mimeType: () => string; value: () => string | Uint8Array }[]
}
type Session = { onClipboardPaste: (content: never) => Promise<void> }
/** The part of IronRDP's backend that the clipboard goes through. */
type ClipboardBackend = {
  ClipboardData: new () => SessionClipboard
  // As methods, because the class below overrides them.
  SessionBuilder: new () => {
    remoteClipboardChangedCallback(callback: (data: SessionClipboard) => void): unknown
    forceClipboardUpdateCallback(callback: () => void): unknown
    connect(): Promise<Session>
  }
}

const contentTypes = ['text/plain', 'text/html', 'image/png'] as const

/** What one side copied, by its type. Text is text, and a picture its bytes. */
export type ClipboardContent = ReadonlyMap<string, string | Uint8Array<ArrayBuffer>>

const contentOf = (data: SessionClipboard): ClipboardContent =>
  new Map(
    data.items().map(item => {
      const value = item.value()
      return [item.mimeType(), typeof value === 'string' ? value : new Uint8Array(value)] as const
    })
  )

/**
 * The clipboard of a session. The component handles it by itself only while the browser lets the page read its
 * clipboard at any time, which `follows` says. Otherwise what the computer copied goes to `onCopied`, and the page
 * gives it something when a person pastes. Give `module` to the component in place of its backend.
 */
export const createRdpClipboard = <Backend extends ClipboardBackend>(
  backend: Backend,
  {
    follows,
    onCopied
  }: {
    follows: () => boolean
    /** The component writes it to the browser's clipboard itself while `written` is true. */
    onCopied: (content: ClipboardContent, written: boolean) => void
  }
) => {
  let session: { onClipboardPaste: (content: SessionClipboard) => Promise<void> } | null = null
  /** The computer asks for it again when its own clipboard starts anew. */
  let last: SessionClipboard | null = null

  const { ClipboardData, SessionBuilder }: ClipboardBackend = backend

  class ClipboardSessionBuilder extends SessionBuilder {
    #changed: ((data: SessionClipboard) => void) | undefined
    #update: (() => void) | undefined

    override remoteClipboardChangedCallback(callback: (data: SessionClipboard) => void) {
      this.#changed = callback
      return this
    }
    override forceClipboardUpdateCallback(callback: () => void) {
      this.#update = callback
      return this
    }
    override async connect() {
      super.remoteClipboardChangedCallback((data: SessionClipboard) => {
        const written = this.#changed !== undefined && follows()
        onCopied(contentOf(data), written)
        if (written) this.#changed?.(data)
      })
      super.forceClipboardUpdateCallback(() => {
        if (this.#update && follows()) this.#update()
        // It can fail only with the session, which says so itself.
        else session?.onClipboardPaste(last ?? new ClipboardData()).catch(() => undefined)
      })
      const connected = await super.connect()
      session = connected as typeof session
      return connected
    }
  }

  return {
    module: { ...backend, SessionBuilder: ClipboardSessionBuilder } as Backend,
    give: async (content: ClipboardContent) => {
      if (!session) throw new Error('The session has not started.')
      const data = new ClipboardData()
      for (const [type, value] of content) {
        if (typeof value === 'string') data.addText(type, value)
        else data.addBinary(type, value)
      }
      if (data.isEmpty()) throw new Error('The clipboard is empty.')
      last = data
      await session.onClipboardPaste(data)
    }
  }
}

/** Browsers name a copied picture like this. It is no file. */
const isPicture = ({ name, type }: File) => name === 'image.png' && type === 'image/png'

/** What a paste in the browser gives the computer: files, else text with its formatting and a picture of it. */
export const rdpOfferOf = (
  data: DataTransfer,
  {
    giveFiles,
    give
  }: {
    giveFiles: (data: DataTransfer, id: string) => void
    /** Null while the component gives everything but files by itself. */
    give: ((content: ClipboardContent) => Promise<void>) | null
  }
): ClipboardOffer | null => {
  const files = [...data.files]
  const id = `${filesPrefix}${files.map(({ name, size, lastModified }) => `${name}/${size}/${lastModified}`).join('/')}`
  const picture = files.length === 1 && isPicture(files[0]) ? files[0] : null
  if (files.length > 0 && !picture) return { id, give: () => giveFiles(data, id) }
  if (!give) return null
  const text = data.getData('text/plain')
  const html = data.getData('text/html')
  if (!text && !picture) return null
  return {
    id: text ? plainLines(text) : id,
    give: async () => {
      const content = new Map<string, string | Uint8Array<ArrayBuffer>>()
      if (text) content.set('text/plain', text)
      if (html) content.set('text/html', html)
      if (picture) content.set('image/png', new Uint8Array(await picture.arrayBuffer()))
      await give(content)
    }
  }
}

/** Reads the browser's clipboard, which asks the person where the browser wants that. */
export const readClipboard = async (): Promise<ClipboardContent> => {
  const { clipboard } = navigator
  if (!clipboard.read) return new Map([['text/plain', await clipboard.readText()]])
  const [item] = await clipboard.read()
  const content = new Map<string, string | Uint8Array<ArrayBuffer>>()
  for (const type of contentTypes) {
    if (!item?.types.includes(type)) continue
    const blob = await item.getType(type)
    content.set(type, type === 'image/png' ? new Uint8Array(await blob.arrayBuffer()) : await blob.text())
  }
  return content
}

/** Puts what the computer copied on the browser's clipboard, or its text alone where the browser takes no more. */
export const writeClipboard = async (content: ClipboardContent) => {
  const { clipboard } = navigator
  if (!clipboard) return
  const text = content.get('text/plain')
  if (typeof ClipboardItem === 'undefined' || !clipboard.write) {
    if (typeof text === 'string') await clipboard.writeText(text)
    return
  }
  const items = contentTypes.flatMap(type => {
    const value = content.get(type)
    return value === undefined ? [] : [[type, new Blob([value], { type })] as const]
  })
  if (items.length > 0) await clipboard.write([new ClipboardItem(Object.fromEntries(items))])
}
