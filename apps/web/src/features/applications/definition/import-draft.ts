import { createImportDrafts, type ImportDraft } from '@/shared/model/machines/import-draft'
import { deviceDefinitionMaxBytes, deviceDefinitionTooLarge } from './device-definition-limits'
import type { DeviceDefinition, DeviceDefinitionError } from './device-definition'

/** The picked file on its way to the create page, which parses it with the same limits as any other file. */
export const deviceImportDrafts = createImportDrafts({
  prefix: 'rebroid.device-import.',
  maxLength: deviceDefinitionMaxBytes
})

export type DeviceDefinitionFileResult =
  ({ ok: true; definition: DeviceDefinition } & ImportDraft) | { ok: false; error: DeviceDefinitionError }

/**
 * Reads a picked file in the browser. Oversized files are refused before their contents are read. The parser
 * and its YAML library load on the first import, so pages that only offer the button stay light.
 */
export const readDeviceDefinitionFile = async (file: File): Promise<DeviceDefinitionFileResult> => {
  if (file.size > deviceDefinitionMaxBytes) {
    return { ok: false, error: deviceDefinitionTooLarge }
  }
  const [text, { parseDeviceDefinition }] = await Promise.all([file.text(), import('./device-definition')])
  const parsed = parseDeviceDefinition(text)
  return parsed.ok ? { ok: true, fileName: file.name, text, definition: parsed.definition } : parsed
}
