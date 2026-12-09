import { IconBraces, IconLayoutDashboard } from '@tabler/icons-react'
import { platformResourceViewHref, type PlatformResourceView } from '@/shared/model/platform/platform-resource-view'
import { ResourceNavigation } from '@/shared/ui/resource-navigation'

const sections = [
  { id: 'overview', label: 'Overview', Icon: IconLayoutDashboard },
  { id: 'inspect', label: 'Inspect', Icon: IconBraces }
] as const

export const PlatformResourceViewNavigation = ({
  label,
  path,
  view
}: {
  label: string
  /** The resource page path; undefined while loading. */
  path?: string
  view: PlatformResourceView
}) => (
  <ResourceNavigation
    label={label}
    items={sections.map(({ id, label: itemLabel, Icon }) => ({
      id,
      label: itemLabel,
      icon: <Icon className='size-3.5' />,
      href: path ? platformResourceViewHref(path, id) : undefined,
      current: view === id
    }))}
  />
)
