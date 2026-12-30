import { z } from 'zod'

/** A picked file, kept as text so that the create page reads it like any other file. */
export type ImportDraft = { fileName: string; text: string }

/**
 * Hands a picked file from the Machines page to the create page of its kind: through session storage under a one-time
 * key, so its contents never enter the URL.
 */
export const createImportDrafts = ({ prefix, maxLength }: { prefix: string; maxLength: number }) => {
  const draftSchema = z.object({ fileName: z.string(), text: z.string().max(maxLength) })
  return {
    store: (draft: ImportDraft) => {
      const key = crypto.randomUUID()
      sessionStorage.setItem(prefix + key, JSON.stringify(draft))
      return key
    },
    /** Returns the draft once and removes it, so a reload or a later visit does not refill the form. */
    take: (key: string): ImportDraft | null => {
      const storageKey = prefix + key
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
  }
}

/** The query parameter that carries the key of a draft. */
export const importDraftParam = 'import'

/** Takes the key of a used draft out of the address, without a navigation. */
export const removeImportKeyFromUrl = () => {
  const url = new URL(window.location.href)
  if (!url.searchParams.has(importDraftParam)) return
  url.searchParams.delete(importDraftParam)
  window.history.replaceState(window.history.state, '', url)
}
