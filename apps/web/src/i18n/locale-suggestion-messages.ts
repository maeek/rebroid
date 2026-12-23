import en from './messages/en/localeSuggestion.json'
import pl from './messages/pl/localeSuggestion.json'
import zh from './messages/zh/localeSuggestion.json'
import type { Locale } from './locales'

/**
 * The browser language suggestion in every locale. It speaks the suggested language, which is not the page's, so
 * this one small namespace ships to the client for all locales.
 */
export const localeSuggestionMessages: Record<Locale, Record<keyof typeof en, string>> = { en, pl, zh }
