import type { formats } from '@/i18n/formats'
import type { Messages } from '@/i18n/load-messages'
import type { Locale } from '@/i18n/locales'

declare module 'next-intl' {
  interface AppConfig {
    Locale: Locale
    Messages: Messages
    Formats: typeof formats
  }
}
