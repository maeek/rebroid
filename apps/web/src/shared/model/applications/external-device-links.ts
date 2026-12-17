export const externalDeviceViews = {
  overview: 'Overview',
  connection: 'Connection',
  activity: 'Activity',
  diagnostics: 'Diagnostics',
  workflows: 'Workflows',
  'ai-agent': 'AI agent'
} as const

export type ExternalDeviceView = keyof typeof externalDeviceViews

export const externalDeviceHref = (id: string, view: ExternalDeviceView = 'overview') => {
  const base = `/machines/external/${encodeURIComponent(id)}`
  return view === 'overview' ? base : `${base}?view=${view}`
}

export const externalDeviceViewerHref = (id: string, attachmentId: string) =>
  `${externalDeviceHref(id)}?${new URLSearchParams({ attachment: attachmentId })}`
