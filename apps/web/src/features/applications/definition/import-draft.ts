import { z } from 'zod'
import { deviceDefinitionMaxBytes, deviceDefinitionTooLarge } from './device-definition-limits'
import type { DeviceDefinition, DeviceDefinitionError } from './device-definition'

/** The picked file, kept as text so the create page parses it with the same limits as any other file. */
export type ImportDraft = { fileName: string; text: string }

const storagePrefix = 'rebroid.device-import.'
const draftSchema = z.object({ fileName: z.string(), text: z.string().max(deviceDefinitionMaxBytes) })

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

/** Keeps the draft for the create page under a one-time key, so its contents never enter the URL. */
export const storeImportDraft = (draft: ImportDraft) => {
  const key = crypto.randomUUID()
  sessionStorage.setItem(storagePrefix + key, JSON.stringify(draft))
  return key
}

/** Returns the draft once and removes it, so a reload or a later visit does not refill the form. */
export const takeImportDraft = (key: string): ImportDraft | null => {
  const storageKey = storagePrefix + key
  let stored: string | null = null
  try {
    stored = sessionStorage.getItem(storageKey)
    sessionStorage.removeItem(storageKey)
  } catch {
    return null
  }
  if (!stored) return null
  try {
    const parsed = draftSchema.safeParse(JSON.parse(stored))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}
