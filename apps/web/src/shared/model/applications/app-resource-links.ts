import { pagePath, withQuery } from '@/shared/navigation/path'

/** The sections of a device's page. */
export const appResourceViews = [
  'overview',
  'ai-agent',
  'workflows',
  'files',
  'activity',
  'diagnostics',
  'configuration',
  'network',
  'profiles'
] as const
export type AppResourceView = (typeof appResourceViews)[number]

/** The page of each section of a device. */
export const appResourcePage = (view: AppResourceView) =>
  view === 'overview' ? '/machines/android/[slug]' : (`/machines/android/[slug]/${view}` as const)

export const appResourceHref = (
  appId: string,
  view: AppResourceView = 'overview',
  query: Record<string, string | null | undefined> = {}
) => withQuery(pagePath(appResourcePage(view), { slug: appId }), query)
