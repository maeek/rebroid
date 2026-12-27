import type { ActionResult } from '@/shared/actions/action-result'
import type { Icon } from '@tabler/icons-react'

export type FileEntry = {
  name: string
  /** Names the entry within its source. The parts of a path are separated by `/`. */
  path: string
  type: 'file' | 'directory'
  /** Null for a folder, and where the source does not know it. */
  sizeBytes: number | null
  /** What a folder holds, where the source counts it. */
  itemCount: number | null
  modifiedAt: string | null
}

/** A folder with a name of its own. */
export type FilePlace = { path: string; label: string; Icon?: Icon }

export type FileFolder = {
  entries: FileEntry[]
  /** The folder holds more than its entries say. */
  truncated?: boolean
  /** The topmost folder that can be opened, where only an answer says so. It replaces the `roots` of the source. */
  root?: FilePlace
}

type FileUpload = {
  file: File
  folder: string
  /** Replace a file of the same name. */
  overwrite: boolean
  signal: AbortSignal
  /** From 0 to 100. */
  onProgress: (progress: number) => void
}

/** What became of a sent file: its entry where the source knows it, and else the folder is read again. */
export type UploadedFile = { name: string; entry?: FileEntry }

export type FileUploads = {
  /** How many files are sent at once. */
  parallel: number
  /** Fails with an `AbortError` when its signal aborts, and else with an error for the person. */
  send: (upload: FileUpload) => Promise<UploadedFile>
  /** Whether it failed because the name is taken, so that the person can replace the file. */
  isTaken?: (error: unknown) => boolean
}

/**
 * Where a file browser has its files from. The browser offers only the actions that are here. Keep a source stable
 * between renders.
 */
export type FileSource = {
  /** Names the files in the query cache. Another key is another set of files: uploads to the old one stop. */
  queryKey: readonly unknown[]
  /** The folder that opens first. */
  start: string
  /** The topmost folders. The path bar begins with the innermost one that holds the open folder. */
  roots: readonly FilePlace[]
  /** Shortcuts above the path bar, and the rest of them in a menu. */
  places?: { quick: readonly FilePlace[]; more: readonly FilePlace[] }
  /** Sorts names with a leading dot after the others of their kind. */
  hiddenLast?: boolean
  list: (folder: string, signal: AbortSignal) => Promise<FileFolder>
  download?: (entry: FileEntry) => Promise<void> | void
  uploads?: FileUploads
  createFolder?: (folder: string, name: string) => Promise<FileEntry>
  rename?: (entry: FileEntry, name: string) => Promise<FileEntry>
  remove?: (entry: FileEntry) => Promise<void>
  /** Answers for each path, in their order. */
  removeMany?: (paths: string[]) => Promise<ActionResult<ActionResult<unknown>[]>>
  /** The address of a picture of the entry, or null for one without. */
  previewUrl?: (entry: FileEntry) => string | null
  /** Words for a failure. Without it, the message of the error. */
  failureText?: (error: unknown) => string
}
