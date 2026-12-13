import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDatabase, resetDatabaseForTests } from '@/server/persistence/database'
import { webSchemaVersion } from '@/server/persistence/schema'
import { createWebSnapshot, removeWebSnapshot, sendWebSnapshot } from './web-snapshot'
import type { AddressInfo } from 'node:net'

const mfaKey = 'test-mfa-encryption-key-with-at-least-32-characters'

let dataDirectory: string
let iconsDirectory: string

beforeEach(async () => {
  dataDirectory = await mkdtemp(join(tmpdir(), 'rebroid-web-snapshot-'))
  iconsDirectory = join(dataDirectory, 'device-icons')
  vi.stubEnv('WEB_DATABASE_PATH', join(dataDirectory, 'web.sqlite'))
  vi.stubEnv('WEB_DEVICE_ICONS_PATH', iconsDirectory)
  vi.stubEnv('MFA_ENCRYPTION_KEY', mfaKey)
  resetDatabaseForTests()
  getDatabase()
    .prepare('INSERT INTO recent_devices (user_id, device_id, opened_at) VALUES (?, ?, ?)')
    .run('user-1', 'device-1', 1)
  await mkdir(iconsDirectory)
  await writeFile(join(iconsDirectory, 'device-1.json'), '{"fileName":"device-1.0123.png"}\n')
  await writeFile(join(iconsDirectory, 'device-1.0123.png'), Buffer.from([1, 2, 3]))
  await writeFile(join(iconsDirectory, 'device-2.json.abcd.tmp'), 'partial write')
})

afterEach(async () => {
  resetDatabaseForTests()
  vi.unstubAllEnvs()
  await rm(dataDirectory, { recursive: true, force: true })
})

/** Data directory entries besides the live database, its WAL files and the icons. */
const leftovers = async () =>
  (await readdir(dataDirectory)).filter(name => !name.startsWith('web.sqlite') && name !== 'device-icons')

describe('createWebSnapshot', () => {
  it('snapshots the live database, the icon files, the MFA key and the schema version under the data directory', async () => {
    const snapshot = await createWebSnapshot()
    try {
      expect(snapshot.directory.startsWith(dataDirectory)).toBe(true)
      expect(snapshot.mfaKey).toBe(mfaKey)
      expect(snapshot.webSchemaVersion).toBe(webSchemaVersion)
      expect(snapshot.icons.map(icon => icon.fileName).sort()).toEqual(['device-1.0123.png', 'device-1.json'])
      for (const icon of snapshot.icons) {
        expect(icon.path.startsWith(snapshot.directory)).toBe(true)
        expect(await readFile(icon.path)).toEqual(await readFile(join(iconsDirectory, icon.fileName)))
      }

      const copy = new Database(snapshot.databasePath, { readonly: true })
      expect(copy.pragma('user_version', { simple: true })).toBe(webSchemaVersion)
      expect(copy.pragma('journal_mode', { simple: true })).toBe('delete')
      expect(copy.prepare('SELECT device_id FROM recent_devices').all()).toEqual([{ device_id: 'device-1' }])
      copy.close()
    } finally {
      await removeWebSnapshot(snapshot)
    }
    expect(await leftovers()).toEqual([])
  })

  it('works without device icons or an MFA key', async () => {
    await rm(iconsDirectory, { recursive: true })
    vi.stubEnv('MFA_ENCRYPTION_KEY', '')

    const snapshot = await createWebSnapshot()
    await removeWebSnapshot(snapshot)

    expect(snapshot.icons).toEqual([])
    expect(snapshot.mfaKey).toBeNull()
  })
})

describe('createWebSnapshot with an invalid MFA key', () => {
  it('fails clearly instead of backing up a key web cannot use', async () => {
    vi.stubEnv('MFA_ENCRYPTION_KEY', 'too-short')

    await expect(createWebSnapshot()).rejects.toThrow(/MFA_ENCRYPTION_KEY/)
    expect(await leftovers()).toEqual([])
  })
})

describe('sendWebSnapshot', () => {
  let server: Server
  let respond: () => { status: number; body: string }
  const received: Array<{ method?: string; url?: string; form: FormData }> = []

  beforeEach(async () => {
    received.length = 0
    respond = () => ({ status: 200, body: '{}' })
    server = createServer((request, response) => {
      const chunks: Buffer[] = []
      request.on('data', (chunk: Buffer) => chunks.push(chunk))
      request.on('end', async () => {
        const body = Buffer.concat(chunks)
        const form = await new Response(body, {
          headers: { 'content-type': request.headers['content-type'] ?? '' }
        }).formData()
        received.push({
          method: request.method,
          url: request.url,
          form
        })
        const reply = respond()
        response.writeHead(reply.status, { 'content-type': 'application/json' }).end(reply.body)
      })
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    vi.stubEnv('ORCHESTRATOR_API_URL', `http://127.0.0.1:${(server.address() as AddressInfo).port}`)
  })

  afterEach(() => new Promise<void>(resolve => server.close(() => resolve())))

  it('uploads the snapshot as multipart to the job and removes its files', async () => {
    await sendWebSnapshot('job/1')

    expect(received).toHaveLength(1)
    const [{ method, url, form }] = received
    expect(method).toBe('PUT')
    expect(url).toBe('/api/v1/backups/jobs/job%2F1/web-snapshot')
    expect(form.get('mfaKey')).toBe(mfaKey)
    expect(form.get('webSchemaVersion')).toBe(String(webSchemaVersion))
    const database = form.get('database') as File
    expect(database.name).toBe('web.sqlite')
    const uploaded = join(dataDirectory, 'uploaded.sqlite')
    await writeFile(uploaded, Buffer.from(await database.arrayBuffer()))
    const copy = new Database(uploaded, { readonly: true })
    expect(copy.prepare('SELECT device_id FROM recent_devices').all()).toEqual([{ device_id: 'device-1' }])
    copy.close()
    await rm(uploaded)
    const icons = form.getAll('icons') as File[]
    expect(icons.map(icon => icon.name).sort()).toEqual(['device-1.0123.png', 'device-1.json'])
    expect(Buffer.from(await icons.find(icon => icon.name.endsWith('.png'))!.arrayBuffer())).toEqual(
      Buffer.from([1, 2, 3])
    )
    expect(await leftovers()).toEqual([])
  })

  it('removes the snapshot files when the orchestrator refuses the upload', async () => {
    respond = () => ({
      status: 409,
      body: JSON.stringify({ message: 'The job is no longer waiting.', code: 'conflict' })
    })

    await expect(sendWebSnapshot('job-1')).rejects.toMatchObject({ status: 409 })
    expect(await leftovers()).toEqual([])
  })
})
