import { describe, expect, it } from 'vitest'
import { deviceImportDrafts, readDeviceDefinitionFile } from './import-draft'

const yaml = 'apiVersion: rebroid.io/device/v1\nkind: ManagedDevice\nmetadata:\n  name: Signal\n'

describe('device definition import draft', () => {
  it('hands a file to the create page once', () => {
    const key = deviceImportDrafts.store({ fileName: 'signal.rebroid.yaml', text: yaml })
    expect(key).toMatch(/^[\w-]+$/)
    expect(deviceImportDrafts.take(key)).toEqual({ fileName: 'signal.rebroid.yaml', text: yaml })
    expect(deviceImportDrafts.take(key)).toBeNull()
  })

  it('ignores unknown keys and malformed drafts', () => {
    expect(deviceImportDrafts.take('missing')).toBeNull()
    sessionStorage.setItem('rebroid.device-import.broken', '{"fileName":1}')
    expect(deviceImportDrafts.take('broken')).toBeNull()
    expect(sessionStorage.getItem('rebroid.device-import.broken')).toBeNull()
  })

  it('reads and parses a picked file, refusing oversized files before reading them', async () => {
    await expect(readDeviceDefinitionFile(new File([yaml], 'signal.yaml'))).resolves.toEqual({
      ok: true,
      fileName: 'signal.yaml',
      text: yaml,
      definition: { name: 'Signal' }
    })
    const huge = new File(['x'], 'huge.yaml')
    Object.defineProperty(huge, 'size', { value: 10 * 1024 * 1024 })
    await expect(readDeviceDefinitionFile(huge)).resolves.toEqual({
      ok: false,
      error: { key: 'tooLarge', values: { kb: 64 } }
    })
    await expect(readDeviceDefinitionFile(new File(['kind: Automation\n'], 'flow.yaml'))).resolves.toMatchObject({
      ok: false
    })
  })
})
