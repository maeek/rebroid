import { createTranslator } from 'next-intl'
import { loadMessages } from '@/i18n/load-messages'
import type { ViewerNamespace, ViewerTranslator } from './viewer-translator'
import type { Locale } from '@/i18n/locales'

/** A viewer translator for specs of pure helpers. English unless a spec is about language behaviour. */
export const createViewerTranslator = <Namespace extends ViewerNamespace = 'viewer'>(
  namespace: Namespace = 'viewer' as Namespace,
  locale: Locale = 'en'
) => createTranslator({ locale, messages: loadMessages(locale), namespace }) as unknown as ViewerTranslator<Namespace>
