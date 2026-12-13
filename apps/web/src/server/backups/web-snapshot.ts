import { openAsBlob } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readdir, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import Database from 'better-sqlite3'
import 'server-only'
import { deviceIconsDirectory } from '@/server/app-icons/store'
import { configuredMfaEncryptionKey } from '@/server/auth/mfa-crypto'
import { requestVoid } from '@/server/orchestrator/request'
import { getDatabase, webDatabasePath } from '@/server/persistence/database'
import { webSchemaVersion } from '@/server/persistence/schema'

/** The web state a backup job needs, copied into a private directory under the web data directory. */
export interface WebSnapshot {
  directory: string
  databasePath: string
  icons: Array<{ fileName: string; path: string }>
  mfaKey: string | null
  webSchemaVersion: number
}

// The orchestrator fails a job whose snapshot has not arrived after 10 minutes.
const uploadTimeoutMs = 10 * 60_000
const iconFileNamePattern = /^[a-zA-Z0-9._-]+$/

/** Icon files and their metadata; half-written `.tmp` files are left out. */
const listIconFiles = async (directory: string) => {
  try {
    const entries = await readdir(directory, { withFileTypes: true })
    return entries
      .filter(entry => entry.isFile() && iconFileNamePattern.test(entry.name) && !entry.name.endsWith('.tmp'))
      .map(entry => entry.name)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
}

const copyIcons = async (directory: string) => {
  const source = deviceIconsDirectory()
  const target = join(directory, 'device-icons')
  await mkdir(target, { mode: 0o700 })
  const icons: WebSnapshot['icons'] = []
  for (const fileName of await listIconFiles(source)) {
    const path = join(target, fileName)
    try {
      await copyFile(join(source, fileName), path)
    } catch (error) {
      // An icon replaced while the snapshot runs is gone; its replacement is listed separately.
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue
      throw error
    }
    icons.push({ fileName, path })
  }
  return icons
}

/** Copies the live database with SQLite's online backup and leaves a single file without a WAL. */
const snapshotDatabase = async (path: string) => {
  await getDatabase().backup(path)
  const copy = new Database(path)
  try {
    copy.pragma('journal_mode = DELETE')
  } finally {
    copy.close()
  }
}

export const removeWebSnapshot = (snapshot: Pick<WebSnapshot, 'directory'>) =>
  rm(snapshot.directory, { recursive: true, force: true })

/** Takes an online snapshot of the web database, the device icons and the MFA key. */
export const createWebSnapshot = async (): Promise<WebSnapshot> => {
  const dataDirectory = dirname(webDatabasePath())
  await mkdir(dataDirectory, { recursive: true })
  const directory = await mkdtemp(join(dataDirectory, '.backup-snapshot-'))
  try {
    const databasePath = join(directory, 'web.sqlite')
    await snapshotDatabase(databasePath)
    return {
      directory,
      databasePath,
      icons: await copyIcons(directory),
      mfaKey: configuredMfaEncryptionKey(),
      webSchemaVersion
    }
  } catch (error) {
    await removeWebSnapshot({ directory })
    throw error
  }
}

/** Multipart body for `PUT /backups/jobs/:id/web-snapshot`. Files are read from disk while the request streams. */
const snapshotForm = async (snapshot: WebSnapshot) => {
  const form = new FormData()
  form.append('webSchemaVersion', String(snapshot.webSchemaVersion))
  if (snapshot.mfaKey) form.append('mfaKey', snapshot.mfaKey)
  form.append('database', await openAsBlob(snapshot.databasePath), 'web.sqlite')
  for (const icon of snapshot.icons) form.append('icons', await openAsBlob(icon.path), icon.fileName)
  return form
}

/** Takes a web snapshot, uploads it to the backup job and always removes the snapshot files. */
export const sendWebSnapshot = async (jobId: string, options: { signal?: AbortSignal } = {}) => {
  const snapshot = await createWebSnapshot()
  try {
    await requestVoid(`/backups/jobs/${encodeURIComponent(jobId)}/web-snapshot`, {
      method: 'PUT',
      body: await snapshotForm(snapshot),
      signal: options.signal,
      timeoutMs: uploadTimeoutMs
    })
  } finally {
    await removeWebSnapshot(snapshot)
  }
}
