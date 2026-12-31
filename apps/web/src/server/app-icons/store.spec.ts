import { mkdtemp, opendir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  cloneStoredAppIcon,
  getStoredAppIcon,
  getStoredAppIcons,
  readStoredAppIcon,
  removeStoredAppIcon,
  setStoredAppIcon
} from './store'

vi.mock('node:fs/promises', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs/promises')>()
  return { ...fs, opendir: vi.fn(fs.opendir), rename: vi.fn(fs.rename), readFile: vi.fn(fs.readFile) }
})

let storage: string
beforeEach(async () => {
  storage = await mkdtemp(join(tmpdir(), 'rebroid-app-icons-'))
  vi.stubEnv('WEB_DEVICE_ICONS_PATH', storage)
})

afterEach(async () => {
  vi.unstubAllEnvs()
  await rm(storage, { recursive: true, force: true })
})

it('uses direct reads if directory enumeration is denied or exceeds the gallery size', async () => {
  const ids = Array.from({ length: 32 }, (_, i) => 'app-' + i)
  const url = await setStoredAppIcon(ids[0], 'data:image/png;base64,AA==')
  vi.mocked(opendir).mockRejectedValueOnce(Object.assign(new Error('Cannot list'), { code: 'EACCES' }))
  expect((await getStoredAppIcons(ids)).get(ids[0])).toBe(url)
  await Promise.all(ids.map(id => writeFile(join(storage, id + '.other'), '')))
  vi.mocked(readFile).mockClear()
  expect((await getStoredAppIcons(ids)).get(ids[0])).toBe(url)
  expect(readFile).toHaveBeenCalledTimes(ids.length)
})

it('reads the next published revision if the previous file disappears during the read', async () => {
  const appId = 'replaced-icon'
  await setStoredAppIcon(appId, 'data:image/png;base64,AA==')
  const fs = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
  vi.mocked(readFile).mockImplementationOnce(async (path, options) => {
    const previous = await fs.readFile(path, options)
    await setStoredAppIcon(appId, 'data:image/png;base64,AQ==')
    return previous
  })
  await expect(readStoredAppIcon(appId)).resolves.toMatchObject({ buffer: Buffer.from([1]) })
})

it('clones an icon and preserves a newer target icon', async () => {
  await setStoredAppIcon('source', 'data:image/png;base64,AQ==')
  await expect(cloneStoredAppIcon('source', 'new-app')).resolves.toMatch(/^\/api\/device-icons\/new-app\?v=/)
  await expect(readStoredAppIcon('new-app')).resolves.toMatchObject({ buffer: Buffer.from([1]) })

  const replacement = await setStoredAppIcon('new-app', 'data:image/png;base64,Ag==')
  await expect(cloneStoredAppIcon('source', 'new-app')).resolves.toBeNull()
  await expect(getStoredAppIcon('new-app')).resolves.toBe(replacement)
})

it('serializes removal and replacement for the same app', async () => {
  const appId = 'concurrent-app'
  await setStoredAppIcon(appId, 'data:image/png;base64,AA==')
  const [, latest] = await Promise.all([
    removeStoredAppIcon(appId),
    setStoredAppIcon(appId, 'data:image/png;base64,AQ==')
  ])
  await expect(getStoredAppIcon(appId)).resolves.toBe(latest)
  await expect(readdir(storage)).resolves.toHaveLength(2)
})
