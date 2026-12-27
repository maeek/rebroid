/** What a computer knows of a file. Times are Unix milliseconds. */
type DriveFileInfo = {
  dir: boolean
  size: number
  created: number
  accessed: number
  written: number
  changed: number
  attributes: number
  deletePending: boolean
}

/**
 * What a computer asks of the folder, with paths separated by `\\`. IronRDP has the same types, but only the Remote
 * Desktop screen may import that library.
 */
export type DriveRequest = { id: number; fileId: number } & (
  | { op: 'create'; path: string; disposition: number; options: number }
  | { op: 'close' | 'stat' | 'volume' | 'reset' }
  | { op: 'read'; offset: number; length: number }
  | { op: 'write'; offset: number; data: Uint8Array }
  /** The last part of `path` is a pattern. */
  | { op: 'list'; path: string }
  /** Zero leaves a time as it is. */
  | { op: 'setBasic'; created: number; written: number; attributes: number }
  | { op: 'setSize'; size: number }
  | { op: 'setDelete'; delete: boolean }
  | { op: 'rename'; to: string; replace: boolean }
  | { op: 'announced'; accepted: boolean }
)

export type DriveReply = {
  id: number
  /** An NTSTATUS. Zero is success. */
  status: number
  fileId?: number
  information?: number
  data?: Uint8Array
  length?: number
  stat?: DriveFileInfo
  entries?: (DriveFileInfo & { name: string })[]
  total?: number
  free?: number
}

/** What a computer may keep here. The browser holds it in memory. */
const sharedFolderBytes = 512 * 1024 ** 2
const maxEntries = 10_000
const maxNameLength = 255
/** A computer that takes the folder does so while the person signs in. */
const announcedWithinMs = 15_000
/** A computer writes a file in many parts, and the list is read again only so often. */
const reportEveryMs = 300

/** The answers of a Windows file system. */
const nt = {
  success: 0,
  invalidHandle: 0xc0000008,
  invalidParameter: 0xc000000d,
  accessDenied: 0xc0000022,
  nameInvalid: 0xc0000033,
  nameNotFound: 0xc0000034,
  nameCollision: 0xc0000035,
  pathNotFound: 0xc000003a,
  deletePending: 0xc0000056,
  diskFull: 0xc000007f,
  isDirectory: 0xc00000ba,
  notEmpty: 0xc0000101,
  notDirectory: 0xc0000103,
  notSupported: 0xc00000bb,
  fileDeleted: 0xc0000123
} as const
const disposition = { supersede: 0, open: 1, create: 2, openIf: 3, overwrite: 4, overwriteIf: 5 } as const
const outcome = { superseded: 0, opened: 1, created: 2, overwritten: 3 } as const
const directoryFile = 0x1
const nonDirectoryFile = 0x40
const deleteOnClose = 0x1000
const directoryAttribute = 0x10

type SharedNode = {
  name: string
  parent: Folder | null
  created: number
  modified: number
  attributes: number
  handles: number
  /** It goes with its last handle. */
  deleting: boolean
  /** It is no longer in the folder, and handles that the computer still has reach nothing. */
  gone: boolean
}
type StoredFile = SharedNode & {
  kind: 'file'
  size: number
  /** `content` holds a file at rest, and `bytes` one that the computer writes to, with room to grow. */
  content: Blob | null
  bytes: Uint8Array<ArrayBuffer> | null
  /** What it takes from the limit. A file of the person stays on their disk until the computer changes it. */
  held: number
}
type Folder = SharedNode & { kind: 'folder'; children: Map<string, StoredFile | Folder> }
type Entry = StoredFile | Folder

type SharedFolderProblem = 'taken' | 'invalid' | 'missing' | 'full'

/** Something that a person cannot do in the folder. */
export class SharedFolderError extends Error {
  constructor(readonly problem: SharedFolderProblem) {
    super(problem)
  }
}

/** An answer to the computer other than success. */
class Refusal extends Error {
  constructor(readonly status: number) {
    super('refused')
  }
}

/**
 * `closed`: no session shares it. `waiting`: one is open, and the computer has not said whether it takes the folder.
 * `refused`: it did not, or said nothing for long.
 */
export type SharedFolderState = 'closed' | 'waiting' | 'shared' | 'refused'

export type SharedFolderEntry = { name: string; kind: 'file' | 'folder'; bytes: number | null; modified: number }

const isCount = (value: number) => Number.isSafeInteger(value) && value >= 0

/** Nothing means that a time stays, and so does one that no date can hold. */
const timeOr = (time: number, known: number) => (time > 0 && time <= 8.64e15 ? time : known)

/** Names are the same in any case, as on Windows. */
const keyOf = (name: string) => name.toLowerCase()

const isName = (name: string) => name !== '' && name.length <= maxNameLength && !/[\p{Cc}<>:"/\\|?*]|[. ]$/u.test(name)

/** What the computer can store under the name of a file that a person chose. */
const storableName = (name: string) =>
  name
    .replace(/[\p{Cc}<>:"/\\|?*]/gu, '_')
    .slice(0, maxNameLength)
    .replace(/[. ]+$/, '') || '_'

/**
 * Whether a name matches a pattern as on Windows, where `<`, `>` and `"` stand for `*`, `?` and `.` in old programs. The
 * pattern is the computer's, so the time it takes must not grow with every star, as that of a regular expression would.
 */
const matchesPattern = (name: string, pattern: string) => {
  if (pattern === '' || pattern === '*.*') return true
  const wanted = keyOf(pattern).replaceAll('<', '*').replaceAll('>', '?').replaceAll('"', '.')
  const given = keyOf(name)
  let at = 0
  let star = -1
  let resume = 0
  let index = 0
  while (index < given.length) {
    if (wanted[at] === '*') {
      star = at
      resume = index
      at += 1
    } else if (at < wanted.length && (wanted[at] === '?' || wanted[at] === given[index])) {
      at += 1
      index += 1
    } else if (star >= 0) {
      at = star + 1
      resume += 1
      index = resume
    } else return false
  }
  while (wanted[at] === '*') at += 1
  return at === wanted.length
}

/**
 * A folder in the browser's memory that a Remote Desktop session shows on the computer as a drive. `answer` is the
 * computer's side, and the rest is the person's, whose paths are separated by `/`.
 */
export const createSharedFolder = ({ limit = sharedFolderBytes, now = Date.now } = {}) => {
  const newNode = (name: string, parent: Folder | null): SharedNode => {
    const time = now()
    return { name, parent, created: time, modified: time, attributes: 0, handles: 0, deleting: false, gone: false }
  }
  const newFolder = (name: string, parent: Folder | null): Folder => ({
    ...newNode(name, parent),
    kind: 'folder',
    children: new Map()
  })
  const newFile = (name: string, parent: Folder, content: Blob): StoredFile => ({
    ...newNode(name, parent),
    kind: 'file',
    size: content.size,
    content,
    bytes: null,
    held: 0
  })
  const root = newFolder('', null)
  let entries = 0
  let held = 0

  // ---------- who is told ----------

  let snapshot: { state: SharedFolderState; version: number } = { state: 'closed', version: 0 }
  const listeners = new Set<() => void>()
  const publish = (part: Partial<typeof snapshot>) => {
    snapshot = { ...snapshot, ...part }
    for (const listener of listeners) listener()
  }
  let reporting: ReturnType<typeof setTimeout> | undefined
  const changed = () => {
    reporting ??= setTimeout(() => {
      reporting = undefined
      publish({ version: snapshot.version + 1 })
    }, reportEveryMs)
  }
  let announcing: ReturnType<typeof setTimeout> | undefined
  const setState = (state: SharedFolderState) => {
    clearTimeout(announcing)
    if (state === 'waiting') announcing = setTimeout(() => setState('refused'), announcedWithinMs)
    if (state !== snapshot.state) publish({ state })
  }

  // ---------- the tree ----------

  const childOf = (folder: Folder, name: string) => folder.children.get(keyOf(name))
  const attach = (entry: Entry, parent: Folder) => {
    entry.parent = parent
    parent.children.set(keyOf(entry.name), entry)
    parent.modified = now()
    changed()
  }
  const detach = (entry: Entry) => {
    const { parent } = entry
    if (!parent || childOf(parent, entry.name) !== entry) return
    parent.children.delete(keyOf(entry.name))
    parent.modified = now()
    changed()
  }
  const assertRoom = (file: StoredFile, bytes: number) => {
    if (held - file.held + bytes > limit) throw new Refusal(nt.diskFull)
  }
  const hold = (file: StoredFile, bytes: number) => {
    assertRoom(file, bytes)
    held += bytes - file.held
    file.held = bytes
  }
  /** Takes an entry out for good, with everything in it. */
  const drop = (entry: Entry) => {
    detach(entry)
    // Folders can be nested deeper than calls can.
    const leaving = [entry]
    for (let next = leaving.pop(); next; next = leaving.pop()) {
      next.gone = true
      entries -= 1
      if (next.kind === 'folder') leaving.push(...next.children.values())
      else {
        held -= next.held
        next.held = 0
      }
    }
  }
  /** Whether an entry is the folder or anywhere in it. */
  const isWithin = (entry: Entry, folder: Entry) => {
    for (let above: Entry | null = entry; above; above = above.parent) if (above === folder) return true
    return false
  }

  // ---------- the bytes ----------

  /** The bytes of a file with room for `size`, for a computer that is about to change them. */
  const writable = async (file: StoredFile, size: number) => {
    const needed = Math.max(size, file.size)
    assertRoom(file, needed)
    const current = file.bytes ?? new Uint8Array(await (file.content ?? new Blob()).arrayBuffer())
    // The person can have deleted it meanwhile.
    if (file.gone) throw new Refusal(nt.fileDeleted)
    hold(file, needed)
    if (current.length >= size && file.bytes) return current
    const room = Math.min(limit, Math.max(size, current.length, Math.min(size * 2, size + 64 * 1024 ** 2)))
    const bytes = new Uint8Array(room)
    bytes.set(current.subarray(0, file.size))
    file.bytes = bytes
    file.content = null
    return bytes
  }
  const resize = async (file: StoredFile, size: number) => {
    // The computer sends a signed number, and a negative one would give back room that nothing took.
    if (!isCount(size)) throw new Refusal(nt.invalidParameter)
    if (size === 0) {
      // Nothing of it is left to read.
      file.bytes = new Uint8Array()
      file.content = null
      file.size = 0
    }
    const bytes = await writable(file, size)
    // What was cut off must not come back.
    if (size < file.size) bytes.fill(0, size, file.size)
    file.size = size
    hold(file, size)
    file.modified = now()
    changed()
  }
  /** The file at rest, which the browser may move out of memory. */
  const contentOf = (file: StoredFile) =>
    file.content ?? new Blob([(file.bytes ?? new Uint8Array()).slice(0, file.size)])
  const rest = (file: StoredFile) => {
    file.content = contentOf(file)
    file.bytes = null
  }

  // ---------- the computer ----------

  const handles = new Map<number, Entry>()
  let lastHandle = 0
  const closeHandle = (id: number) => {
    const entry = handles.get(id)
    if (!entry) return
    handles.delete(id)
    entry.handles -= 1
    if (entry.handles > 0) return
    if (entry.gone) return
    if (entry.deleting && entry.parent && (entry.kind === 'file' || entry.children.size === 0)) drop(entry)
    else if (entry.kind === 'file' && entry.bytes) rest(entry)
  }
  const closeAll = () => {
    for (const id of [...handles.keys()]) closeHandle(id)
  }
  const opened = (id: number) => {
    const entry = handles.get(id)
    if (!entry) throw new Refusal(nt.invalidHandle)
    if (entry.gone) throw new Refusal(nt.fileDeleted)
    return entry
  }
  const openedFile = (id: number) => {
    const entry = opened(id)
    if (entry.kind === 'folder') throw new Refusal(nt.isDirectory)
    return entry
  }
  /** The folder and the name that a path of the computer means. The name is empty for the drive itself. */
  const locate = (path: string) => {
    const names = path.split('\\').filter(Boolean)
    const name = names.pop() ?? ''
    let folder = root
    for (const step of names) {
      const next = childOf(folder, step)
      if (next?.kind !== 'folder') throw new Refusal(nt.pathNotFound)
      folder = next
    }
    return { folder, name }
  }
  const infoOf = (entry: Entry): DriveFileInfo => ({
    dir: entry.kind === 'folder',
    size: entry.kind === 'folder' ? 0 : entry.size,
    created: entry.created,
    accessed: entry.modified,
    written: entry.modified,
    changed: entry.modified,
    attributes: entry.attributes | (entry.kind === 'folder' ? directoryAttribute : 0),
    deletePending: entry.deleting
  })

  const open = (entry: Entry, information: number, options: number) => {
    if (options & deleteOnClose) {
      if (entry === root) throw new Refusal(nt.accessDenied)
      entry.deleting = true
    }
    lastHandle += 1
    entry.handles += 1
    handles.set(lastHandle, entry)
    return { fileId: lastHandle, information, stat: infoOf(entry) }
  }
  const create = async ({ path, disposition: wanted, options }: Extract<DriveRequest, { op: 'create' }>) => {
    const { folder, name } = locate(path)
    const known = name ? childOf(folder, name) : root
    if (known) {
      if (known.deleting) throw new Refusal(nt.deletePending)
      if (wanted === disposition.create) throw new Refusal(nt.nameCollision)
      if (known.kind === 'folder' && options & nonDirectoryFile) throw new Refusal(nt.isDirectory)
      if (known.kind === 'file' && options & directoryFile) throw new Refusal(nt.notDirectory)
      if (wanted === disposition.open || wanted === disposition.openIf) return open(known, outcome.opened, options)
      if (known.kind === 'folder') throw new Refusal(nt.isDirectory)
      await resize(known, 0)
      return open(known, wanted === disposition.supersede ? outcome.superseded : outcome.overwritten, options)
    }
    if (wanted === disposition.open || wanted === disposition.overwrite) throw new Refusal(nt.nameNotFound)
    if (!isName(name)) throw new Refusal(nt.nameInvalid)
    if (entries >= maxEntries) throw new Refusal(nt.diskFull)
    const entry = options & directoryFile ? newFolder(name, folder) : newFile(name, folder, new Blob())
    entries += 1
    attach(entry, folder)
    return open(entry, outcome.created, options)
  }
  const list = (path: string) => {
    const { folder, name: pattern } = locate(path)
    const above = folder.parent ?? folder
    return [
      ...[
        { name: '.', entry: folder },
        { name: '..', entry: above }
      ],
      ...[...folder.children.values()].map(entry => ({ name: entry.name, entry }))
    ]
      .filter(({ name }) => matchesPattern(name, pattern))
      .map(({ name, entry }) => ({ name, ...infoOf(entry) }))
  }
  const rename = (entry: Entry, to: string, replace: boolean) => {
    const { folder, name } = locate(to)
    if (entry === root) throw new Refusal(nt.accessDenied)
    if (!isName(name)) throw new Refusal(nt.nameInvalid)
    if (isWithin(folder, entry)) throw new Refusal(nt.accessDenied)
    const known = childOf(folder, name)
    if (known && known !== entry) {
      if (!replace) throw new Refusal(nt.nameCollision)
      if (known.kind === 'folder' || known.handles > 0) throw new Refusal(nt.accessDenied)
      drop(known)
    }
    detach(entry)
    entry.name = name
    attach(entry, folder)
  }

  const carryOut = async (request: DriveRequest): Promise<Partial<DriveReply>> => {
    switch (request.op) {
      case 'create':
        return create(request)
      case 'close':
        closeHandle(request.fileId)
        return {}
      case 'stat':
        return { stat: infoOf(opened(request.fileId)) }
      case 'volume':
        return { total: limit, free: limit - held }
      case 'list':
        return { entries: list(request.path) }
      case 'read': {
        const file = openedFile(request.fileId)
        if (!isCount(request.offset) || !isCount(request.length)) throw new Refusal(nt.invalidParameter)
        const end = Math.min(file.size, request.offset + request.length)
        if (request.offset >= end) return { data: new Uint8Array() }
        if (file.bytes) return { data: file.bytes.slice(request.offset, end) }
        const part = (file.content ?? new Blob()).slice(request.offset, end)
        return { data: new Uint8Array(await part.arrayBuffer()) }
      }
      case 'write': {
        const file = openedFile(request.fileId)
        if (!isCount(request.offset)) throw new Refusal(nt.invalidParameter)
        const end = request.offset + request.data.length
        const bytes = await writable(file, Math.max(end, file.size))
        bytes.set(request.data, request.offset)
        file.size = Math.max(file.size, end)
        file.modified = now()
        changed()
        return { length: request.data.length }
      }
      case 'setSize':
        await resize(openedFile(request.fileId), request.size)
        return {}
      case 'setBasic': {
        const entry = opened(request.fileId)
        entry.created = timeOr(request.created, entry.created)
        entry.modified = timeOr(request.written, entry.modified)
        entry.attributes = request.attributes ? request.attributes & ~directoryAttribute : entry.attributes
        changed()
        return {}
      }
      case 'setDelete': {
        const entry = opened(request.fileId)
        if (entry === root) throw new Refusal(nt.accessDenied)
        if (request.delete && entry.kind === 'folder' && entry.children.size > 0) throw new Refusal(nt.notEmpty)
        entry.deleting = request.delete
        return {}
      }
      case 'rename':
        rename(opened(request.fileId), request.to, request.replace)
        return {}
      case 'reset':
        closeAll()
        return {}
      case 'announced':
        setState(request.accepted ? 'shared' : 'refused')
        return {}
      default:
        throw new Refusal(nt.notSupported)
    }
  }
  const reply = async (request: DriveRequest): Promise<DriveReply> => {
    try {
      return { id: request.id, status: nt.success, ...(await carryOut(request)) }
    } catch (error) {
      if (error instanceof Refusal) return { id: request.id, status: error.status }
      // The file of the person is gone from their disk, or the browser is out of memory.
      return { id: request.id, status: error instanceof RangeError ? nt.diskFull : nt.accessDenied }
    }
  }
  let last: Promise<unknown> = Promise.resolve()

  // ---------- the person ----------

  const entryAt = (path: string): Entry => {
    let entry: Entry = root
    for (const name of path.split('/').filter(Boolean)) {
      const next: Entry | undefined = entry.kind === 'folder' ? childOf(entry, name) : undefined
      if (!next) throw new SharedFolderError('missing')
      entry = next
    }
    return entry
  }
  const folderAt = (path: string) => {
    const entry = entryAt(path)
    if (entry.kind === 'file') throw new SharedFolderError('missing')
    return entry
  }
  const shown = (entry: Entry): SharedFolderEntry => ({
    name: entry.name,
    kind: entry.kind,
    bytes: entry.kind === 'file' ? entry.size : null,
    modified: entry.modified
  })
  const put = (entry: Entry, folder: Folder) => {
    if (entries >= maxEntries) throw new SharedFolderError('full')
    entries += 1
    attach(entry, folder)
    return shown(entry)
  }

  return {
    /** Carries out what the computer asks, in the order it asked. Null for what takes no answer. */
    answer: (request: DriveRequest): Promise<DriveReply | null> => {
      const answered = last.then(() => reply(request))
      last = answered
      return answered.then(result => (request.id === 0 ? null : result))
    },
    /** A session opened that shares the folder. */
    connected: () => setState('waiting'),
    /** The session ended, and with it whatever the computer had open. */
    disconnected: () => {
      last = last.then(closeAll)
      setState('closed')
    },

    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    getSnapshot: () => snapshot,

    list: (path: string) => [...folderAt(path).children.values()].map(shown),
    read: (path: string) => {
      const entry = entryAt(path)
      if (entry.kind === 'folder') throw new SharedFolderError('missing')
      return contentOf(entry)
    },
    add: (path: string, file: File, overwrite: boolean) => {
      const folder = folderAt(path)
      const name = storableName(file.name)
      const known = childOf(folder, name)
      if (known && (!overwrite || known.kind === 'folder')) throw new SharedFolderError('taken')
      if (known) drop(known)
      return put({ ...newFile(name, folder, file), modified: file.lastModified }, folder)
    },
    createFolder: (path: string, name: string) => {
      const folder = folderAt(path)
      if (!isName(name)) throw new SharedFolderError('invalid')
      if (childOf(folder, name)) throw new SharedFolderError('taken')
      return put(newFolder(name, folder), folder)
    },
    rename: (path: string, name: string) => {
      const entry = entryAt(path)
      if (!entry.parent) throw new SharedFolderError('missing')
      if (!isName(name)) throw new SharedFolderError('invalid')
      const known = childOf(entry.parent, name)
      if (known && known !== entry) throw new SharedFolderError('taken')
      const { parent } = entry
      detach(entry)
      entry.name = name
      attach(entry, parent)
      return shown(entry)
    },
    remove: (path: string) => {
      const entry = entryAt(path)
      if (!entry.parent) throw new SharedFolderError('missing')
      drop(entry)
    }
  }
}

export type SharedFolder = ReturnType<typeof createSharedFolder>

/** The name of the drive on the computer. Old programs show no more than seven characters. */
export const sharedDriveName = 'Rebroid'

const folders = new Map<string, SharedFolder>()

/**
 * The shared folder of one computer. The page keeps it from session to session, and until it is closed or loaded again,
 * which signing out does too.
 */
export const sharedFolderOf = (computer: string): SharedFolder => {
  // A server answers more than one person.
  if (typeof window === 'undefined') return createSharedFolder()
  const known = folders.get(computer)
  if (known) return known
  const folder = createSharedFolder()
  folders.set(computer, folder)
  return folder
}
