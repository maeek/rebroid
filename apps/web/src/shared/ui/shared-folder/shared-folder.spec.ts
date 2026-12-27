import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSharedFolder, type DriveReply, type DriveRequest } from './shared-folder'

type Asked = DriveRequest extends infer Request ? (Request extends DriveRequest ? Omit<Request, 'id'> : never) : never

const open = { disposition: 1, options: 0 }
const create = { disposition: 2, options: 0 }
const encoder = new TextEncoder()

const setUp = (limit?: number) => {
  const folder = createSharedFolder({ limit })
  let id = 0
  const ask = async (request: Asked): Promise<DriveReply> => {
    id += 1
    const reply = await folder.answer({ ...request, id } as DriveRequest)
    if (!reply) throw new Error('The computer got no answer.')
    expect(reply.id).toBe(id)
    return reply
  }
  /** Opens or creates something, and answers with its handle. */
  const handle = async (path: string, how: { disposition: number; options: number }) => {
    const { status, fileId = 0 } = await ask({ op: 'create', fileId: 0, path, ...how })
    expect(status).toBe(0)
    return fileId
  }
  const writeFile = async (path: string, text: string) => {
    const fileId = await handle(path, create)
    await ask({ op: 'write', fileId, offset: 0, data: encoder.encode(text) })
    await ask({ op: 'close', fileId })
  }
  const names = async (path: string) => (await ask({ op: 'list', fileId: 0, path })).entries?.map(({ name }) => name)
  return { folder, ask, handle, writeFile, names }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('what a computer does in the folder', () => {
  it('reads a file that a person put there, in parts', async () => {
    const { folder, ask, handle } = setUp()
    folder.add('', new File(['hello world'], 'Notes.txt', { lastModified: 5_000 }), false)
    // Names are the same in any case.
    const fileId = await handle('\\notes.TXT', open)

    expect((await ask({ op: 'stat', fileId })).stat).toMatchObject({ dir: false, size: 11, written: 5_000 })
    const { data } = await ask({ op: 'read', fileId, offset: 6, length: 100 })
    expect(new TextDecoder().decode(data)).toBe('world')
    expect((await ask({ op: 'read', fileId, offset: 11, length: 100 })).data).toHaveLength(0)
  })

  it('writes a file that a person can then save', async () => {
    const { folder, ask, handle } = setUp()
    const fileId = await handle('\\report.txt', create)
    expect((await ask({ op: 'write', fileId, offset: 0, data: encoder.encode('first ') })).length).toBe(6)
    await ask({ op: 'write', fileId, offset: 6, data: encoder.encode('second') })
    // It is there while it is being written too.
    expect(await folder.read('report.txt').text()).toBe('first second')
    await ask({ op: 'setSize', fileId, size: 5 })
    await ask({ op: 'setSize', fileId, size: 7 })
    await ask({ op: 'close', fileId })

    expect(await folder.read('report.txt').text()).toBe('first\0\0')
    expect(folder.list('')).toEqual([expect.objectContaining({ name: 'report.txt', kind: 'file', bytes: 7 })])
  })

  it('leaves the file of the person as it is on their disk', async () => {
    const { folder, ask, handle } = setUp()
    const file = new File(['mine'], 'a.txt')
    folder.add('', file, false)
    const fileId = await handle('\\a.txt', open)
    await ask({ op: 'write', fileId, offset: 0, data: encoder.encode('theirs') })

    expect(await folder.read('a.txt').text()).toBe('theirs')
    expect(await file.text()).toBe('mine')
  })

  it.each([
    ['*', ['.', '..', 'a.txt', 'b.log', 'sub']],
    ['*.*', ['.', '..', 'a.txt', 'b.log', 'sub']],
    ['*.TXT', ['a.txt']],
    ['?.log', ['b.log']],
    ['<.txt', ['a.txt']],
    ['a.txt', ['a.txt']],
    ['nothing', []]
  ])('lists what matches %s', async (pattern, expected) => {
    const { folder, names } = setUp()
    folder.add('', new File([''], 'a.txt'), false)
    folder.add('', new File([''], 'b.log'), false)
    folder.createFolder('', 'sub')
    expect(await names(`\\${pattern}`)).toEqual(expected)
  })

  it('takes no longer for a pattern full of stars', async () => {
    const { folder, names } = setUp()
    folder.add('', new File([''], 'a'.repeat(250)), false)
    expect(await names(`\\${'*a'.repeat(100)}b`)).toEqual([])
  })

  it('keeps to the ways of opening a file', async () => {
    const { ask, handle, writeFile } = setUp()
    const status = async (path: string, disposition: number, options = 0) =>
      (await ask({ op: 'create', fileId: 0, path, disposition, options })).status
    await writeFile('\\a.txt', 'text')
    await handle('\\sub', { disposition: 2, options: 0x1 })

    expect(await status('\\missing.txt', 1)).toBe(0xc0000034)
    expect(await status('\\missing\\a.txt', 2)).toBe(0xc000003a)
    expect(await status('\\A.txt', 2)).toBe(0xc0000035)
    expect(await status('\\a.txt', 1, 0x1)).toBe(0xc0000103)
    expect(await status('\\sub', 1, 0x40)).toBe(0xc00000ba)
    expect(await status('\\a:b', 2)).toBe(0xc0000033)
    // Overwriting empties it.
    const { information, stat } = await ask({ op: 'create', fileId: 0, path: '\\a.txt', disposition: 5, options: 0 })
    expect({ information, size: stat?.size }).toEqual({ information: 3, size: 0 })
  })

  it('moves a file, and replaces another one only when asked to', async () => {
    const { folder, ask, handle, writeFile } = setUp()
    folder.createFolder('', 'sub')
    await writeFile('\\a.txt', 'a')
    await writeFile('\\sub\\b.txt', 'b')
    const fileId = await handle('\\a.txt', open)

    expect((await ask({ op: 'rename', fileId, to: '\\sub\\b.txt', replace: false })).status).toBe(0xc0000035)
    expect((await ask({ op: 'rename', fileId, to: '\\sub\\b.txt', replace: true })).status).toBe(0)
    expect(folder.list('').map(({ name }) => name)).toEqual(['sub'])
    expect(await folder.read('sub/b.txt').text()).toBe('a')
  })

  it('never puts a folder into itself', async () => {
    const { folder, ask, handle } = setUp()
    folder.createFolder('', 'a')
    folder.createFolder('a', 'b')
    const fileId = await handle('\\a', open)
    expect((await ask({ op: 'rename', fileId, to: '\\a\\b\\c', replace: false })).status).toBe(0xc0000022)
  })

  it('deletes with the last handle, and only an empty folder', async () => {
    const { folder, ask, handle, writeFile } = setUp()
    await writeFile('\\a.txt', 'a')
    folder.createFolder('', 'sub')
    folder.add('sub', new File([''], 'b.txt'), false)
    const file = await handle('\\a.txt', open)
    await ask({ op: 'setDelete', fileId: file, delete: true })
    expect(folder.list('')).toHaveLength(2)
    await ask({ op: 'close', fileId: file })
    expect(folder.list('').map(({ name }) => name)).toEqual(['sub'])

    const full = await handle('\\sub', open)
    expect((await ask({ op: 'setDelete', fileId: full, delete: true })).status).toBe(0xc0000101)
    // Programs for Windows also ask for it as they open a file.
    await ask({ op: 'close', fileId: await handle('\\sub\\b.txt', { disposition: 1, options: 0x1000 }) })
    expect(folder.list('sub')).toEqual([])
  })

  it('takes no more than the limit, and gives back what is deleted', async () => {
    const { folder, ask, handle, writeFile } = setUp(10)
    // What a person adds stays on their disk.
    folder.add('', new File(['x'.repeat(50)], 'big.txt'), false)
    await writeFile('\\a.txt', '12345678')
    expect(await ask({ op: 'volume', fileId: 0 })).toMatchObject({ total: 10, free: 2 })

    const fileId = await handle('\\b.txt', create)
    expect((await ask({ op: 'write', fileId, offset: 0, data: encoder.encode('123') })).status).toBe(0xc000007f)
    folder.remove('a.txt')
    expect((await ask({ op: 'write', fileId, offset: 0, data: encoder.encode('123') })).status).toBe(0)
    expect(await ask({ op: 'volume', fileId: 0 })).toMatchObject({ free: 7 })
  })

  it('does not write on to a file that the person deleted', async () => {
    const { folder, ask, handle } = setUp(10)
    const fileId = await handle('\\a.txt', create)
    await ask({ op: 'write', fileId, offset: 0, data: encoder.encode('123') })
    folder.remove('a.txt')

    expect((await ask({ op: 'write', fileId, offset: 3, data: encoder.encode('4') })).status).toBe(0xc0000123)
    expect((await ask({ op: 'close', fileId })).status).toBe(0)
    expect(await ask({ op: 'volume', fileId: 0 })).toMatchObject({ free: 10 })
    expect(folder.list('')).toEqual([])
  })

  it('refuses numbers that would get round the limit or break the list', async () => {
    const { folder, ask, handle } = setUp(10)
    const fileId = await handle('\\a.txt', create)
    expect((await ask({ op: 'setSize', fileId, size: -1_000 })).status).toBe(0xc000000d)
    expect((await ask({ op: 'write', fileId, offset: -4, data: encoder.encode('text') })).status).toBe(0xc000000d)
    expect((await ask({ op: 'read', fileId, offset: -4, length: 4 })).status).toBe(0xc000000d)
    expect((await ask({ op: 'write', fileId, offset: 0, data: new Uint8Array(11) })).status).toBe(0xc000007f)
    expect(await ask({ op: 'volume', fileId: 0 })).toMatchObject({ total: 10, free: 10 })

    const [{ modified }] = folder.list('')
    await ask({ op: 'setBasic', fileId, created: -5, written: 1e300, attributes: 0 })
    expect(folder.list('')).toEqual([expect.objectContaining({ modified })])
  })

  it('refuses a handle that is closed', async () => {
    const { ask, handle } = setUp()
    const fileId = await handle('\\a.txt', create)
    await ask({ op: 'close', fileId })
    expect((await ask({ op: 'read', fileId, offset: 0, length: 1 })).status).toBe(0xc0000008)
  })
})

describe('what a person does in the folder', () => {
  it('replaces a file only when asked to', async () => {
    const { folder } = setUp()
    folder.add('', new File(['old'], 'a.txt'), false)
    expect(() => folder.add('', new File(['new'], 'A.TXT'), false)).toThrow(
      expect.objectContaining({ problem: 'taken' })
    )
    folder.add('', new File(['new'], 'A.TXT'), true)
    expect(folder.list('')).toHaveLength(1)
    expect(await folder.read('a.txt').text()).toBe('new')
  })

  it('gives a file a name that the computer can store', () => {
    const { folder } = setUp()
    expect(folder.add('', new File([''], 'a:b?.txt'), false).name).toBe('a_b_.txt')
  })

  it('creates, renames and deletes folders with what is in them', () => {
    const { folder } = setUp()
    folder.createFolder('', 'one')
    folder.createFolder('one', 'two')
    expect(() => folder.createFolder('', 'a/b')).toThrow(expect.objectContaining({ problem: 'invalid' }))
    expect(folder.rename('one', 'ONE').name).toBe('ONE')
    expect(folder.list('one').map(({ name }) => name)).toEqual(['two'])
    folder.remove('one')
    expect(() => folder.list('one')).toThrow(expect.objectContaining({ problem: 'missing' }))
  })
})

describe('the state of the folder', () => {
  const notification = (request: Asked) => ({ ...request, id: 0 }) as DriveRequest

  it('follows the session, and what the computer says about the drive', async () => {
    const { folder } = setUp()
    const state = () => folder.getSnapshot().state
    expect(state()).toBe('closed')
    folder.connected()
    expect(state()).toBe('waiting')
    expect(await folder.answer(notification({ op: 'announced', fileId: 0, accepted: true }))).toBeNull()
    expect(state()).toBe('shared')
    vi.advanceTimersByTime(60_000)
    expect(state()).toBe('shared')
    folder.disconnected()
    expect(state()).toBe('closed')
  })

  it('says so when the computer never takes the drive, until it does', async () => {
    const { folder } = setUp()
    folder.connected()
    vi.advanceTimersByTime(20_000)
    expect(folder.getSnapshot().state).toBe('refused')
    await folder.answer(notification({ op: 'announced', fileId: 0, accepted: true }))
    expect(folder.getSnapshot().state).toBe('shared')
  })

  it('ends what the computer had open with the session, and keeps the files', async () => {
    const { folder, ask, handle } = setUp()
    const fileId = await handle('\\a.txt', create)
    await ask({ op: 'write', fileId, offset: 0, data: encoder.encode('half') })
    folder.disconnected()
    expect((await ask({ op: 'stat', fileId })).status).toBe(0xc0000008)
    expect(await folder.read('a.txt').text()).toBe('half')
  })

  it('tells of many changes once', async () => {
    const { folder, writeFile } = setUp()
    const listener = vi.fn()
    const stop = folder.subscribe(listener)
    await writeFile('\\a.txt', 'a')
    await writeFile('\\b.txt', 'b')
    expect(listener).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1_000)
    expect(listener).toHaveBeenCalledOnce()
    stop()
    folder.remove('a.txt')
    vi.advanceTimersByTime(1_000)
    expect(listener).toHaveBeenCalledOnce()
  })
})
