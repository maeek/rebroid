import { pseudoLocale, type Locale } from './locales'
import type { Messages } from './load-messages'

/** A language the browser can load, or the stretched English of development. */
export type ClientCatalog = Locale | typeof pseudoLocale

const chunks: Record<Locale, () => Promise<{ messages: unknown }>> = {
  en: () => import('./client-catalog/en'),
  pl: () => import('./client-catalog/pl')
}

const load = async (catalog: ClientCatalog): Promise<Messages> => {
  // Development keeps the English fallback for a missing translation, which needs both languages.
  if (process.env.NODE_ENV === 'development') {
    const { loadMessages } = await import('./load-messages')
    return catalog === pseudoLocale ? loadMessages('en', { pseudo: true }) : loadMessages(catalog)
  }
  // `i18n:check` keeps every language complete, so the chunk of one language is enough.
  const { messages } = await chunks[catalog === pseudoLocale ? 'en' : catalog]()
  return messages as Messages
}

const requested = new Map<ClientCatalog, Promise<Messages>>()

/** The messages of a language as one promise, as `use` needs. A failed download is asked for again next time. */
export const clientMessages = (catalog: ClientCatalog): Promise<Messages> => {
  const known = requested.get(catalog)
  if (known) return known
  const messages = load(catalog)
  requested.set(catalog, messages)
  messages.catch(() => requested.delete(catalog))
  return messages
}
