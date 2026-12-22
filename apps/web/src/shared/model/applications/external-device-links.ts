import { pagePath, withQuery } from '@/shared/navigation/path'

/** The sections of an external device's page, in tab order. */
export const externalDeviceViews = [
  'overview',
  'connection',
  'activity',
  'diagnostics',
  'workflows',
  'ai-agent'
] as const

export type ExternalDeviceView = (typeof externalDeviceViews)[number]

/** The page of each section of an external device. */
export const externalDevicePage = (view: ExternalDeviceView) =>
  view === 'overview' ? '/machines/external/[id]' : (`/machines/external/[id]/${view}` as const)

export const externalDeviceHref = (
  id: string,
  view: ExternalDeviceView = 'overview',
  query: Record<string, string | null | undefined> = {}
) => withQuery(pagePath(externalDevicePage(view), { id }), query)

/** A link to the screen names the attachment it was made for. Once the device is attached anew, it opens nothing. */
export const linkedAttachment = (link: string | null | undefined, current: string | null) => {
  const stale = typeof link === 'string' && link !== current
  return { stale, attachmentId: stale ? null : current }
}

export const externalDeviceViewerHref = (id: string, attachmentId: string) =>
  externalDeviceHref(id, 'overview', { attachment: attachmentId })
