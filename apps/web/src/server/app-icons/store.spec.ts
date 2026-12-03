import { mkdtemp, opendir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  cloneStoredAppIcon,
  getStoredAppIcon,
  getStoredAppIcons,
  readStoredAppIcon,
  removeStoredAppIcon,
  setInitialStoredAppIcon,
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

it('reads the published icon after upload and replacement and sees removal', async () => {
  const appId = 'edited-app'
  await expect(getStoredAppIcon(appId)).resolves.toBeNull()
  const first = await setStoredAppIcon(appId, 'data:image/png;base64,AA==')
  await expect(getStoredAppIcon(appId)).resolves.toBe(first)

  const second = await setStoredAppIcon(appId, 'data:image/png;base64,AQ==')
  expect(second).toMatch(/^\/api\/device-icons\/edited-app\?v=/)
  expect(second).not.toBe(first)
  await expect(getStoredAppIcon(appId)).resolves.toBe(second)
  await expect(readStoredAppIcon(appId)).resolves.toMatchObject({ buffer: Buffer.from([1]) })
  await expect(readdir(storage)).resolves.toHaveLength(2)

  await removeStoredAppIcon(appId)
  await expect(getStoredAppIcon(appId)).resolves.toBeNull()
  await expect(readStoredAppIcon(appId)).resolves.toBeNull()
  await expect(readdir(storage)).resolves.toEqual([])
})

it('probes only published metadata in a sparse gallery and sees writes and removals between reads', async () => {
  const ids = Array.from({ length: 64 }, (_, i) => 'app-' + i)
  const [custom, legacy, missingFile, corrupt] = ids
  const url = await setStoredAppIcon(custom, 'data:image/png;base64,AA==')
  await writeFile(join(storage, legacy + '.json'), JSON.stringify({ icon: 'data:image/png;base64,AQ==' }))
  await writeFile(
    join(storage, missingFile + '.json'),
    JSON.stringify({
      icon: '/api/device-icons/' + missingFile,
      fileName: missingFile + '.png',
      mimeType: 'image/png'
    })
  )
  await writeFile(join(storage, corrupt + '.json'), 'invalid')
  vi.mocked(readFile).mockClear()
  const icons = await getStoredAppIcons(ids)
  expect(icons.get(custom)).toBe(url)
  expect(icons.get(legacy)).toMatch(/^\/api\/device-icons\/app-1\?v=/)
  expect(icons.get(missingFile)).toBeNull()
  expect(icons.get(corrupt)).toBeNull()
  expect(
    vi
      .mocked(readFile)
      .mock.calls.every(([path]) =>
        [custom, legacy, missingFile, corrupt].some(id => path === join(storage, id + '.json'))
      )
  ).toBe(true)
  await removeStoredAppIcon(custom)
  const added = await setStoredAppIcon(ids[30], 'data:image/png;base64,Ag==')
  const refreshed = await getStoredAppIcons(ids)
  expect(refreshed.get(custom) ?? null).toBeNull()
  expect(refreshed.get(ids[30])).toBe(added)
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

it('reads a removed icon as absent after a write from another server bundle', async () => {
  const appId = 'cross-bundle-removal'
  const url = await setStoredAppIcon(appId, 'data:image/png;base64,AA==')
  await expect(getStoredAppIcon(appId)).resolves.toBe(url)

  vi.resetModules()
  const writer = await import('./store')
  expect(writer.getStoredAppIcon).not.toBe(getStoredAppIcon)
  await writer.removeStoredAppIcon(appId)

  await expect(readStoredAppIcon(appId)).resolves.toBeNull()
  await expect(getStoredAppIcon(appId)).resolves.toBeNull()
})

it('does not publish an icon whose metadata points to a missing image', async () => {
  const appId = 'missing-image'
  const url = `/api/device-icons/${appId}`
  await writeFile(
    join(storage, `${appId}.json`),
    JSON.stringify({ icon: url, fileName: `${appId}.png`, mimeType: 'image/png' })
  )

  await expect(getStoredAppIcon(appId)).resolves.toBeNull()
  await expect(readStoredAppIcon(appId)).resolves.toBeNull()
})

it('keeps the previous image readable if publication fails', async () => {
  const appId = 'failed-replacement'
  const first = await setStoredAppIcon(appId, 'data:image/png;base64,AA==')
  vi.mocked(rename).mockRejectedValueOnce(new Error('Could not publish metadata'))
  await expect(setStoredAppIcon(appId, 'data:image/png;base64,AQ==')).rejects.toThrow('Could not publish metadata')
  await expect(getStoredAppIcon(appId)).resolves.toBe(first)
  await expect(readStoredAppIcon(appId)).resolves.toMatchObject({ buffer: Buffer.from([0]) })
  await expect(readdir(storage)).resolves.toHaveLength(2)
})

it('reads and clones icons saved before versioned URLs', async () => {
  const appId = 'legacy-app'
  const url = `/api/device-icons/${appId}`
  await writeFile(
    join(storage, `${appId}.json`),
    JSON.stringify({ icon: url, fileName: `${appId}.png`, mimeType: 'image/png' })
  )
  await writeFile(join(storage, `${appId}.png`), Buffer.from([1]))

  await expect(getStoredAppIcon(appId)).resolves.toBe(url)
  const cloned = await cloneStoredAppIcon(appId, 'cloned-app')
  expect(cloned).toMatch(/^\/api\/device-icons\/cloned-app\?v=/)
  await expect(readStoredAppIcon('cloned-app')).resolves.toMatchObject({ buffer: Buffer.from([1]) })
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

it('clones an inline legacy icon and preserves a newer target icon', async () => {
  await writeFile(join(storage, 'legacy-inline.json'), JSON.stringify({ icon: 'data:image/png;base64,AQ==' }))
  await expect(cloneStoredAppIcon('legacy-inline', 'new-app')).resolves.toMatch(/^\/api\/device-icons\/new-app\?v=/)
  await expect(readStoredAppIcon('new-app')).resolves.toMatchObject({ buffer: Buffer.from([1]) })

  const replacement = await setStoredAppIcon('new-app', 'data:image/png;base64,Ag==')
  await expect(cloneStoredAppIcon('legacy-inline', 'new-app')).resolves.toBeNull()
  await expect(getStoredAppIcon('new-app')).resolves.toBe(replacement)
})

it('preserves the existing icon when the submitted data decodes to an empty file', async () => {
  const existing = await setStoredAppIcon('app', 'data:image/png;base64,AA==')
  await expect(setStoredAppIcon('app', 'data:image/png;base64,   ')).rejects.toThrow('image data')
  await expect(getStoredAppIcon('app')).resolves.toBe(existing)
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

it('publishes a creation icon once and leaves an existing icon intact', async () => {
  const appId = 'new-app'
  const first = await setInitialStoredAppIcon(appId, 'data:image/png;base64,AA==')
  expect(first).toMatch(/^\/api\/device-icons\/new-app\?v=/)

  vi.resetModules()
  const writer = await import('./store')
  await expect(writer.setInitialStoredAppIcon(appId, 'data:image/png;base64,AQ==')).resolves.toBeNull()
  await expect(getStoredAppIcon(appId)).resolves.toBe(first)
  await expect(readdir(storage)).resolves.toHaveLength(2)
})
