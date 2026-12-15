import type { useTranslations } from 'next-intl'

/** A `viewer` message namespace, such as `viewer` or `viewer.actions.power`. */
export type ViewerNamespace = Extract<NonNullable<Parameters<typeof useTranslations>[0]>, `viewer${string}`>

/** The translator `useTranslations(namespace)` returns, for pure helpers that build viewer copy. */
export type ViewerTranslator<Namespace extends ViewerNamespace = 'viewer'> = ReturnType<
  typeof useTranslations<Namespace>
>
