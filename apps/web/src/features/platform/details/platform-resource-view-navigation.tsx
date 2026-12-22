import { IconBraces, IconLayoutDashboard } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { platformResourceViewHref, type PlatformResourceView } from '@/shared/model/platform/platform-resource-view'
import { ResourceNavigation } from '@/shared/ui/resource-navigation'
import type { Route } from 'next'

const sections = [
  { id: 'overview', Icon: IconLayoutDashboard },
  { id: 'inspect', Icon: IconBraces }
] as const

export const PlatformResourceViewNavigation = ({
  label,
  path,
  view
}: {
  label: string
  /** The resource page path; undefined while loading. */
  path?: Route
  view: PlatformResourceView
}) => {
  const t = useTranslations('platformDetails.navigation')

  return (
    <ResourceNavigation
      label={label}
      items={sections.map(({ id, Icon }) => ({
        id,
        label: t(`views.${id}`),
        icon: <Icon className='size-3.5' />,
        href: path ? platformResourceViewHref(path, id) : undefined,
        current: view === id
      }))}
    />
  )
}
