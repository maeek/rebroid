import type { useTranslations } from 'next-intl'

/** Translates keys in the `platform` namespace, for helpers that build copy outside a component. */
export type PlatformTranslator = ReturnType<typeof useTranslations<'platform'>>
