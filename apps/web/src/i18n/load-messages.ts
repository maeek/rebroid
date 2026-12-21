import * as en from './messages/en'
import * as pl from './messages/pl'
import { pseudoLocalize } from './pseudo-locale'
import type { Locale } from './locales'

export type Messages = typeof en

type MessageTree = { [key: string]: string | MessageTree }

const catalogs: Record<Locale, MessageTree> = { en, pl }

const reportedMissing = new Set<string>()

const reportMissing = (locale: Locale, key: string) => {
  if (process.env.NODE_ENV !== 'development' || reportedMissing.has(`${locale}:${key}`)) return
  reportedMissing.add(`${locale}:${key}`)
  console.warn(`[i18n] Missing ${locale} message "${key}", using English.`)
}

/** The source tree with each message replaced by the translation when one exists. */
const withFallback = (source: MessageTree, translated: MessageTree | undefined, locale: Locale, path: string) => {
  const result: MessageTree = {}
  for (const [key, value] of Object.entries(source)) {
    const keyPath = path ? `${path}.${key}` : key
    const candidate = translated?.[key]
    if (typeof value === 'string') {
      if (typeof candidate === 'string') result[key] = candidate
      else {
        reportMissing(locale, keyPath)
        result[key] = value
      }
    } else {
      result[key] = withFallback(value, typeof candidate === 'object' ? candidate : undefined, locale, keyPath)
    }
  }
  return result
}

const mapMessages = (tree: MessageTree, transform: (message: string) => string): MessageTree =>
  Object.fromEntries(
    Object.entries(tree).map(([key, value]) => [
      key,
      typeof value === 'string' ? transform(value) : mapMessages(value, transform)
    ])
  )

/**
 * Every namespace for a locale, shared by every request; callers must not change it. A message missing from a translation falls back to English, and development logs
 * the key. `pseudo` returns the English messages stretched and accented.
 */
const built = new Map<string, Messages>()

/** Builds a tree once per process: the catalogs never change while it runs, and every request asks for one. */
const buildOnce = (key: string, build: () => Messages): Messages => {
  let messages = built.get(key)
  if (!messages) {
    messages = build()
    built.set(key, messages)
  }
  return messages
}

export const loadMessages = (locale: Locale, { pseudo = false } = {}): Messages => {
  if (pseudo) return buildOnce('pseudo', () => mapMessages(en, pseudoLocalize) as Messages)
  if (locale === 'en') return buildOnce('en', () => ({ ...en }))
  return buildOnce(locale, () => withFallback(en, catalogs[locale], locale, '') as Messages)
}
